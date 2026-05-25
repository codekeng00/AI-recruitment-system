import { NextResponse } from "next/server"
import { runOutreachWorkflow } from "@/lib/outreach-workflow"

export const runtime = "nodejs"

export async function POST(req) {
  try {
    const payload = await req.json()
    const sessionId = String(payload.session_id ?? "").trim()
    const candidateId = String(payload.candidate_id ?? "").trim()
    const channel = String(payload.channel ?? "email").trim().toLowerCase()
    const mode = String(payload.mode ?? "preview").trim().toLowerCase()

    if (!sessionId) {
      return NextResponse.json({ status: "failed", reason: "session_id is required." }, { status: 400 })
    }
    if (!candidateId) {
      return NextResponse.json({ status: "failed", reason: "candidate_id is required." }, { status: 400 })
    }
    if (!["email", "linkedin"].includes(channel)) {
      return NextResponse.json({ status: "failed", reason: "channel must be email or linkedin." }, { status: 400 })
    }
    if (!["preview", "send"].includes(mode)) {
      return NextResponse.json({ status: "failed", reason: "mode must be preview or send." }, { status: 400 })
    }

    const result = await runOutreachWorkflow({
      ...payload,
      session_id: sessionId,
      candidate_id: candidateId,
      channel,
      mode,
    })

    const event = result.outreachEvents?.at(-1) ?? null
    const status = result.sendResult?.status ?? event?.status ?? "failed"
    const response = {
      status,
      reason: status === "failed" ? result.sendResult?.reason ?? result.errors?.at(-1)?.message ?? "" : "",
      provider: result.sendResult?.provider ?? "",
      provider_message_id: result.sendResult?.provider_message_id ?? event?.provider_message_id ?? "",
      channel,
      message_type: event?.message_type ?? result.messageDraft?.message_type ?? result.linkedinDraft?.message_type ?? "",
      candidate_name: result.candidate?.name ?? "",
      recipient: event?.recipient ?? result.candidate?.email ?? result.sendResult?.linkedin_url ?? "",
      subject: event?.subject ?? result.messageDraft?.subject ?? "",
      event_id: event?.event_id ?? "",
      linkedin_url: result.sendResult?.linkedin_url ?? event?.linkedin_url ?? "",
      message: result.linkedinDraft?.message ?? result.messageDraft?.text ?? "",
      duplicate_event_id: result.sendResult?.duplicate_event_id ?? "",
    }

    const statusCode = response.status === "failed" ? 400 : 200
    return NextResponse.json(response, { status: statusCode })
  } catch (error) {
    return NextResponse.json(
      { status: "failed", reason: error instanceof Error ? error.message : "Outreach failed." },
      { status: 500 },
    )
  }
}
