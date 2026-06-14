import { NextResponse } from "next/server"
import { loadAnalysisSession, saveAnalysisSession } from "@/lib/session-store"
import { runRecruitingWorkflowData } from "@/lib/worker-recruiting-workflow"

export const dynamic = "force-dynamic"

export async function POST(request) {
  try {
    const { session_id: sessionId, clarification_answers: clarificationAnswers } = await request.json()
    if (!sessionId) {
      return NextResponse.json({ error: "session_id is required." }, { status: 400 })
    }

    const session = await loadAnalysisSession(sessionId)
    const result = runRecruitingWorkflowData(session.job_description, session.input_resumes ?? [])
    result.session_id = sessionId
    result.clarification_answers = clarificationAnswers ?? {}
    const updated = await saveAnalysisSession({
      jobDescription: session.job_description,
      resumes: session.input_resumes ?? [],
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
