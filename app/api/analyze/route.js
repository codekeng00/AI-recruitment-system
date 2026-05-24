import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { NextResponse } from "next/server"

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
  return `${command} backend failed: ${detail}`
}

function safeFileName(name, index) {
  const parsed = path.parse(name || `resume-${index + 1}.txt`)
  const base = parsed.name.replace(/[^a-z0-9_-]/gi, "_") || `resume-${index + 1}`
  const ext = parsed.ext.replace(/[^a-z0-9.]/gi, "") || ".txt"
  return `${base}${ext}`
}

async function runPythonBackend(jobDescription, resumes) {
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
    const pythonCandidates = process.platform === "win32" ? ["py", "python"] : ["python3", "python"]
    const missingCommands = []

    for (const command of pythonCandidates) {
      try {
        const { stdout } = await execFileAsync(command, args, {
          cwd: /* turbopackIgnore: true */ process.cwd(),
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

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData()
      cleanJobDescription = String(formData.get("jobDescription") ?? "").trim()
      const files = formData.getAll("resumes").filter(file => file && typeof file === "object" && "arrayBuffer" in file)
      cleanResumes = await Promise.all(files.map(async file => ({
        name: file.name,
        bytes: Buffer.from(await file.arrayBuffer()),
      })))
    } else {
      const { jobDescription, resumes } = await req.json()
      cleanJobDescription = String(jobDescription ?? "").trim()
      cleanResumes = (Array.isArray(resumes) ? resumes : [])
        .map((resume, index) => ({
          name: `resume-${index + 1}.txt`,
          bytes: Buffer.from(String(resume ?? "").trim(), "utf8"),
        }))
        .filter(resume => resume.bytes.length > 0)
    }

    if (!cleanJobDescription) {
      return NextResponse.json({ error: "Job description is required." }, { status: 400 })
    }

    if (cleanResumes.length === 0) {
      return NextResponse.json({ error: "At least one readable resume is required." }, { status: 400 })
    }

    const result = await runPythonBackend(cleanJobDescription, cleanResumes)
    return NextResponse.json({ result })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Analysis failed." },
      { status: 500 },
    )
  }
}
