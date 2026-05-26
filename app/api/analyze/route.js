import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { NextResponse } from "next/server"
import { saveAnalysisSession, saveFeedbackRecord } from "@/lib/session-store"
import { storeResumesToChroma, isChromaAvailable } from "@/lib/chromadb-client"

export const runtime = "nodejs"

const execFileAsync = promisify(execFile)

function pythonNotFound(error) {
  const output = `${error?.message ?? ""}\n${error?.stderr ?? ""}\n${error?.stdout ?? ""}`
  return error?.code === "ENOENT" || output.includes("Python was not found")
}

function backendErrorMessage(command, error) {
  const detail = String(error?.stderr || error?.stdout || error?.message || "Analysis failed.").trim()
  if (detail.includes("Install pypdf")) {
    return "PDF resume parsing requires the Python package `pypdf`. Install backend dependencies with `py -m pip install -r backend/requirements.txt`, then try again."
  }
  if (detail.includes("Install python-docx")) {
    return "DOCX resume parsing requires the Python package `python-docx`. Install backend dependencies with `py -m pip install -r backend/requirements.txt`, then try again."
  }
  if (
    detail.includes("Install PyMuPDF") ||
    detail.includes("Install Pillow") ||
    detail.includes("Install pytesseract") ||
    detail.includes("Install the Tesseract OCR engine")
  ) {
    return "OCR resume parsing requires backend OCR dependencies and the Tesseract OCR engine. Install Python dependencies with `py -m pip install -r backend/requirements.txt`, install Tesseract on the machine, then try again."
  }
  return `${command} backend failed: ${detail}`
}

function safeFileName(name, index) {
  const parsed = path.parse(name || `resume-${index + 1}.txt`)
  const base = parsed.name.replace(/[^a-z0-9_-]/gi, "_") || `resume-${index + 1}`
  const ext = parsed.ext.replace(/[^a-z0-9.]/gi, "") || ".txt"
  return `${base}${ext}`
}

function sessionResumesFromParsedOutput(result, fallbackResumes) {
  const parsedResumes = Array.isArray(result?.parsed_resumes) ? result.parsed_resumes : []
  const readable = parsedResumes
    .map((resume, index) => ({
      name: resume.file_name ?? fallbackResumes[index]?.name ?? `resume-${index + 1}.txt`,
      text: String(resume.text ?? "").trim(),
    }))
    .filter(resume => resume.text.length > 0)

  if (readable.length > 0) return readable

  return fallbackResumes
    .filter(resume => {
      const ext = path.extname(resume.name ?? "").toLowerCase()
      return ext === ".txt" || ext === ".md" || ext === ""
    })
    .map((resume, index) => ({
      name: resume.name ?? `resume-${index + 1}.txt`,
      text: resume.bytes.toString("utf8").trim(),
    }))
    .filter(resume => resume.text.length > 0)
}

async function runPythonBackend(jobDescription, resumes, options = {}) {
  const workDir = await mkdtemp(path.join(tmpdir(), "recruiting-analysis-"))

  try {
    const jdPath = path.join(workDir, "jd.txt")
    await writeFile(jdPath, jobDescription, "utf8")

    const resumePaths = await Promise.all(resumes.map(async (resume, index) => {
      const resumePath = path.join(workDir, safeFileName(resume.name, index))
      await writeFile(resumePath, resume.bytes)
      return resumePath
    }))

    const args = ["-m", "backend", "--jd", jdPath, ...resumePaths.flatMap(resumePath => ["--resume", resumePath]), "--json"]
    if (options.sessionId) {
      args.push("--session-id", options.sessionId)
    }
    if (options.clarificationAnswers) {
      args.push("--clarification-answers", JSON.stringify(options.clarificationAnswers))
    }
    if (options.customSkillWeights) {
      args.push("--custom-skill-weights", JSON.stringify(options.customSkillWeights))
    }
    const pythonCandidates = process.platform === "win32" ? ["py", "python"] : ["python3", "python"]
    const missingCommands = []
    // 确保 Python 能找到 backend 模块：将项目根目录添加到 PYTHONPATH
    const projectRoot = process.cwd()
    const env = { ...process.env, PYTHONPATH: projectRoot }

    for (const command of pythonCandidates) {
      try {
        const { stdout } = await execFileAsync(command, args, {
          cwd: projectRoot,
          env: env,
          maxBuffer: 1024 * 1024 * 8,
          windowsHide: true,
          timeout: 120000,
        })
        return JSON.parse(stdout)
      } catch (error) {
        if (pythonNotFound(error)) {
          missingCommands.push(command)
          continue
        }
        throw new Error(backendErrorMessage(command, error))
      }
    }

    throw new Error(`Python was not found. Tried: ${missingCommands.join(", ")}. Install Python 3 and make sure either "py" or "python" is available on PATH.`)
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

export async function POST(req) {
  try {
    const contentType = req.headers.get("content-type") ?? ""
    let cleanJobDescription = ""
    let cleanResumes = []
    let clarificationAnswers = null
    let customSkillWeights = null
    let feedback = null

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData()
      cleanJobDescription = String(formData.get("jobDescription") ?? "").trim()
      const clarificationPayload = String(formData.get("clarificationAnswers") ?? "").trim()
      const weightsPayload = String(formData.get("customSkillWeights") ?? "").trim()
      const feedbackPayload = String(formData.get("feedback") ?? "").trim()
      clarificationAnswers = clarificationPayload ? JSON.parse(clarificationPayload) : null
      customSkillWeights = weightsPayload ? JSON.parse(weightsPayload) : null
      feedback = feedbackPayload ? JSON.parse(feedbackPayload) : null
      const files = formData.getAll("resumes").filter(file => file && typeof file === "object" && "arrayBuffer" in file)
      cleanResumes = await Promise.all(files.map(async file => ({
        name: file.name,
        bytes: Buffer.from(await file.arrayBuffer()),
      })))
    } else {
      const { jobDescription, resumes, clarificationAnswers: answers, customSkillWeights: weights, feedback: feedbackPayload } = await req.json()
      cleanJobDescription = String(jobDescription ?? "").trim()
      clarificationAnswers = answers ?? null
      customSkillWeights = weights ?? null
      feedback = feedbackPayload ?? null
      cleanResumes = (Array.isArray(resumes) ? resumes : [])
        .map((resume, index) => ({
          name: `resume-${index + 1}.txt`,
          bytes: Buffer.from(String(resume ?? "").trim(), "utf8"),
        }))
        .filter(resume => resume.bytes.length > 0)
    }

    if (feedback?.event_type) {
      const saved = await saveFeedbackRecord(feedback)
      return NextResponse.json({ feedback: saved })
    }

    if (!cleanJobDescription) {
      return NextResponse.json({ error: "Job description is required." }, { status: 400 })
    }

    if (cleanResumes.length === 0) {
      return NextResponse.json({ error: "At least one readable resume is required." }, { status: 400 })
    }

    const result = await runPythonBackend(cleanJobDescription, cleanResumes, {
      clarificationAnswers,
      customSkillWeights,
    })
    const sessionResumes = sessionResumesFromParsedOutput(result, cleanResumes)

    // 准备 ChromaDB 存储所需的简历数据（包含候选人 ID 和姓名）
    const chromaResumes = sessionResumes.map((resume, index) => {
      const candidate = (result.candidates || [])[index] || {}
      return {
        name: resume.name,
        text: resume.text,
        candidateId: candidate.id || `candidate-${index + 1}`,
        candidateName: candidate.name || `Candidate ${index + 1}`,
      }
    })

    const session = await saveAnalysisSession({
      jobDescription: cleanJobDescription,
      resumes: sessionResumes,
      result,
    })

    // 将简历存储到 ChromaDB 以供后续语义搜索（失败不影响主流程）
    try {
      const chromaOk = await isChromaAvailable()
      if (chromaOk) {
        await storeResumesToChroma(session.session_id, chromaResumes, cleanJobDescription, result)
        console.log("[Analyze] Resumes stored to ChromaDB for session", session.session_id)
      }
    } catch (chromaError) {
      console.warn("[Analyze] ChromaDB storage failed (non-blocking):", chromaError.message)
    }

    return NextResponse.json({ result: session.workflow_outputs })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Analysis failed." },
      { status: 500 },
    )
  }
}
