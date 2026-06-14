import { getCloudflareContext } from "@opennextjs/cloudflare"
import { NextResponse } from "next/server"
import { appendOutreachEvent, loadAnalysisSession } from "@/lib/session-store"
import { composeCandidateEmailContent } from "@/lib/outreach/email-content-agent"
import { sendEmail } from "@/lib/outreach/email-service"
import { composeLinkedInInvite } from "@/lib/outreach/templates"

export const dynamic = "force-dynamic"

function findCandidate(session, candidateId) {
  const candidates = session.workflow_outputs?.leaderboard ?? []
  const target = String(candidateId).toLowerCase()
  return candidates.find(candidate =>
    String(candidate.id ?? "").toLowerCase() === target ||
    String(candidate.name ?? "").toLowerCase() === target)
}

export async function POST(request) {
  try {
    const payload = await request.json()
    const sessionId = String(payload.session_id ?? "").trim()
    const candidateId = String(payload.candidate_id ?? "").trim()
    const channel = String(payload.channel ?? "email").toLowerCase()
    const mode = String(payload.mode ?? "preview").toLowerCase()
    if (!sessionId || !candidateId) {
      return NextResponse.json({ status: "failed", reason: "session_id and candidate_id are required." }, { status: 400 })
    }
    if (!["email", "linkedin"].includes(channel) || !["preview", "send"].includes(mode)) {
      return NextResponse.json({ status: "failed", reason: "Invalid channel or mode." }, { status: 400 })
    }

    const session = await loadAnalysisSession(sessionId)
    const candidate = findCandidate(session, candidateId)
    if (!candidate) {
      return NextResponse.json({ status: "failed", reason: "Candidate was not found." }, { status: 404 })
    }

    const duplicate = (session.outreach_events ?? []).find(event =>
      event.candidate_id === candidate.id &&
      event.channel === channel &&
      ["sent", "sent_demo", "simulated"].includes(event.status))
    if (duplicate && !payload.force && mode === "send") {
      return NextResponse.json({
        status: "confirmation_required",
        reason: "A successful outreach event already exists for this candidate.",
        duplicate_event_id: duplicate.event_id,
      })
    }

    const requirementProfile = session.workflow_outputs?.requirement_profile ?? {}
    const { env } = getCloudflareContext()
    let draft
    let sendResult
    if (channel === "linkedin") {
      draft = composeLinkedInInvite({ candidate, requirementProfile })
      sendResult = {
        status: mode === "preview" ? "preview" : "simulated",
        provider: "linkedin_simulation",
        linkedin_url: candidate.linkedin_url ||
          `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(candidate.name)}`,
      }
    } else {
      draft = await composeCandidateEmailContent({
        candidate,
        rankingEntry: candidate,
        requirementProfile,
        phoneCallUrl: payload.phone_call_url || env.OUTREACH_PHONE_CALL_URL || "",
        technicalAssessmentRequired: true,
      })
      sendResult = await sendEmail({
        to: candidate.email,
        subject: draft.subject,
        text: draft.text,
        mode,
      })
    }

    const event = await appendOutreachEvent(sessionId, {
      candidate_id: candidate.id,
      candidate_name: candidate.name,
      channel,
      message_type: draft.message_type,
      recipient: channel === "email" ? sendResult.recipient || candidate.email : sendResult.linkedin_url,
      original_recipient: sendResult.original_recipient || "",
      subject: draft.subject || "",
      status: sendResult.status,
      provider_message_id: sendResult.provider_message_id || "",
      reason: sendResult.reason || "",
      linkedin_url: sendResult.linkedin_url || candidate.linkedin_url || "",
      message: draft.message || draft.text || "",
      email_content_agent: draft.content_agent || null,
    })

    const response = {
      status: sendResult.status,
      reason: sendResult.reason || "",
      provider: sendResult.provider || "",
      provider_message_id: sendResult.provider_message_id || "",
      channel,
      message_type: draft.message_type,
      candidate_name: candidate.name,
      recipient: event.recipient,
      original_recipient: event.original_recipient,
      subject: draft.subject || "",
      email_content_agent: draft.content_agent || null,
      event_id: event.event_id,
      linkedin_url: event.linkedin_url,
      message: event.message,
    }
    return NextResponse.json(response, { status: response.status === "failed" ? 400 : 200 })
  } catch (error) {
    return NextResponse.json(
      { status: "failed", reason: error instanceof Error ? error.message : "Outreach failed." },
      { status: 500 },
    )
  }
}
