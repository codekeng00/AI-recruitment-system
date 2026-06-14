import { getCloudflareContext } from "@opennextjs/cloudflare"
import { NextResponse } from "next/server"
import { saveAnalysisSession, saveFeedbackRecord } from "@/lib/session-store"
import { runRecruitingWorkflowData } from "@/lib/worker-recruiting-workflow"

export const dynamic = "force-dynamic"

const TEXT_TYPES = new Set(["text/plain", "text/markdown", "text/csv", "application/json"])

async function convertFiles(files) {
  const { env } = getCloudflareContext()
  const resumes = []
  const conversionInputs = []

  for (const file of files) {
    const type = file.type || "application/octet-stream"
    if (TEXT_TYPES.has(type) || /\.(txt|md|csv|json)$/i.test(file.name)) {
      resumes.push({ name: file.name, text: (await file.text()).trim() })
    } else {
      conversionInputs.push({
        name: file.name,
        blob: new Blob([await file.arrayBuffer()], { type }),
      })
    }
  }

  if (conversionInputs.length) {
    const converted = await env.AI.toMarkdown(conversionInputs)
    const results = Array.isArray(converted) ? converted : [converted]
    for (const result of results) {
      if (result.format === "error") {
        throw new Error(`Could not read ${result.name}: ${result.error}`)
      }
      resumes.push({ name: result.name, text: String(result.data ?? "").trim() })
    }
  }

  return resumes.filter(resume => resume.text)
}

export async function POST(request) {
  try {
    const contentType = request.headers.get("content-type") ?? ""
    let jobDescription = ""
    let resumes = []
    let feedback = null

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData()
      jobDescription = String(formData.get("jobDescription") ?? "").trim()
      const feedbackPayload = String(formData.get("feedback") ?? "").trim()
      feedback = feedbackPayload ? JSON.parse(feedbackPayload) : null
      const files = formData.getAll("resumes").filter(value => value instanceof File)
      resumes = await convertFiles(files)
    } else {
      const payload = await request.json()
      jobDescription = String(payload.jobDescription ?? "").trim()
      feedback = payload.feedback ?? null
      resumes = (Array.isArray(payload.resumes) ? payload.resumes : [])
        .map((resume, index) => {
          if (resume && typeof resume === "object") {
            return {
              name: String(resume.name ?? resume.filename ?? `resume-${index + 1}.txt`),
              text: String(resume.text ?? resume.content ?? "").trim(),
            }
          }
          return { name: `resume-${index + 1}.txt`, text: String(resume ?? "").trim() }
        })
        .filter(resume => resume.text)
    }

    if (feedback?.event_type) {
      return NextResponse.json({ feedback: await saveFeedbackRecord(feedback) })
    }
    if (!jobDescription) {
      return NextResponse.json({ error: "Job description is required." }, { status: 400 })
    }
    if (!resumes.length) {
      return NextResponse.json({ error: "At least one readable resume is required." }, { status: 400 })
    }

    const result = runRecruitingWorkflowData(jobDescription, resumes)
    const session = await saveAnalysisSession({ jobDescription, resumes, result })
    return NextResponse.json({ result: session.workflow_outputs })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Analysis failed." },
      { status: 500 },
    )
  }
}
