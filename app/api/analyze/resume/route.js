import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { NextResponse } from "next/server"
import { loadAnalysisSession, saveAnalysisSession } from "@/lib/session-store"

export const runtime = "nodejs"

const execFileAsync = promisify(execFile)

function pythonNotFound(error) {
  const output = `${error?.message ?? ""}\n${error?.stderr ?? ""}\n${error?.stdout ?? ""}`
  return error?.code === "ENOENT" || output.includes("Python was not found")
}

async function runPythonBackend(jobDescription, resumes, { sessionId, clarificationAnswers }) {
  const workDir = await mkdtemp(path.join(tmpdir(), "recruiting-analysis-resume-"))
  try {
    const jdPath = path.join(workDir, "jd.txt")
    await writeFile(jdPath, jobDescription, "utf8")
    const resumePaths = await Promise.all(resumes.map(async (resume, index) => {
      const parsed = path.parse(resume.name ?? `resume-${index + 1}.txt`)
      const safeBase = (parsed.name || `resume-${index + 1}`).replace(/[^a-z0-9_-]/gi, "_")
      const safeName = `${safeBase}.txt`
      const resumePath = path.join(workDir, safeName)
      await writeFile(resumePath, resume.text ?? "", "utf8")
      return resumePath
    }))

    const args = [
      "-m", "backend",
      "--jd", jdPath,
      ...resumePaths.flatMap(resumePath => ["--resume", resumePath]),
      "--json",
      "--session-id", sessionId,
      "--clarification-answers", JSON.stringify(clarificationAnswers),
    ]
    const commands = process.platform === "win32" ? ["py", "python"] : ["python3", "python"]
    for (const command of commands) {
      try {
        const { stdout } = await execFileAsync(command, args, {
          cwd: /* turbopackIgnore: true */ process.cwd(),
          maxBuffer: 1024 * 1024 * 8,
          windowsHide: true,
          timeout: 120000,
        })
        return JSON.parse(stdout)
      } catch (error) {
        if (pythonNotFound(error)) continue
        const detail = String(error?.stderr || error?.stdout || error?.message || "Analysis failed.").trim()
        throw new Error(`${command} backend failed: ${detail}`)
      }
    }
    throw new Error("Python was not found. Install Python 3 and make sure `py` or `python` is available on PATH.")
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

export async function POST(req) {
  try {
    const { session_id: sessionId, clarification_answers: clarificationAnswers } = await req.json()
    if (!sessionId) {
      return NextResponse.json({ error: "session_id is required." }, { status: 400 })
    }
    if (!clarificationAnswers || typeof clarificationAnswers !== "object") {
      return NextResponse.json({ error: "clarification_answers is required." }, { status: 400 })
    }

    const session = await loadAnalysisSession(sessionId)
    const resumes = session.input_resumes ?? []
    if (resumes.length === 0) {
      return NextResponse.json({ error: "Paused session does not contain resumable resume text." }, { status: 409 })
    }

    const result = await runPythonBackend(session.job_description, resumes, {
      sessionId,
      clarificationAnswers,
    })
    const updated = await saveAnalysisSession({
      jobDescription: session.job_description,
      resumes,
      result,
    })
    return NextResponse.json({ result: updated.workflow_outputs })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Resume failed." },
      { status: 500 },
    )
  }
}
