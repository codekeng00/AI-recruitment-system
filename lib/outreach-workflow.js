import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { appendOutreachEvent, loadAnalysisSession } from "@/lib/session-store"
import { retrieveOutreachMemory } from "@/lib/outreach-memory"
import { validateExamLink } from "@/lib/outreach/exam-link"
import { sendEmail } from "@/lib/outreach/email-service"
import { sendOrSimulateLinkedIn } from "@/lib/outreach/linkedin-service"
import {
  composeLinkedInInvite,
  composePhoneBriefingEmail,
  composeTechnicalAssessmentEmail,
} from "@/lib/outreach/templates"

const TECHNICAL_ROLE_RE = /\b(engineer|developer|programmer|data scientist|data analyst|machine learning|devops|cloud|security|cyber|software|backend|frontend|full stack|qa|sre|it support|system administrator)\b/i
const TECHNICAL_SKILLS = new Set([
  "python", "java", "javascript", "typescript", "react", "node.js", "sql",
  "aws", "azure", "gcp", "docker", "kubernetes", "linux", "terraform",
  "machine learning", "deep learning", "pytorch", "tensorflow", "spark",
  "api", "microservices", "ci/cd", "cybersecurity", "networking",
])

function requiresTechnicalAssessment(requirementProfile) {
  const role = String(requirementProfile?.role ?? "")
  const skills = [
    ...(requirementProfile?.hard_skills ?? []),
    ...(requirementProfile?.industry_keywords ?? []),
  ].map(skill => String(skill).toLowerCase())

  return TECHNICAL_ROLE_RE.test(role) || skills.some(skill => TECHNICAL_SKILLS.has(skill))
}

function findCandidate(session, candidateId) {
  const outputs = session?.workflow_outputs ?? {}
  const leaderboard = outputs.leaderboard ?? []
  const candidates = outputs.candidates ?? []
  const byId = item => String(item?.id ?? "") === String(candidateId)
  const byName = item => String(item?.name ?? "").toLowerCase() === String(candidateId).toLowerCase()
  const rankingEntry = leaderboard.find(byId) ?? leaderboard.find(byName) ?? null
  const candidate = candidates.find(byId) ?? candidates.find(byName) ?? rankingEntry
  return candidate ? { candidate: { ...candidate, ...(rankingEntry ?? {}) }, rankingEntry: rankingEntry ?? candidate } : null
}

function existingSuccessfulEvent(session, candidate, messageType, channel) {
  return (session?.outreach_events ?? []).find(event =>
    event?.candidate_id === candidate?.id &&
    event?.channel === channel &&
    event?.message_type === messageType &&
    ["sent", "simulated"].includes(event?.status),
  )
}

const OutreachState = Annotation.Root({
  sessionId: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  candidateId: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  channel: Annotation({ reducer: (_left, right) => right, default: () => "email" }),
  mode: Annotation({ reducer: (_left, right) => right, default: () => "preview" }),
  force: Annotation({ reducer: (_left, right) => right, default: () => false }),
  session: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  jobDescription: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  requirementProfile: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  candidate: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  rankingEntry: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  retrievedMemory: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  technicalAssessmentRequired: Annotation({ reducer: (_left, right) => right, default: () => false }),
  examUrl: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  phoneCallUrl: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  examLinkStatus: Annotation({ reducer: (_left, right) => right, default: () => "not_checked" }),
  messageDraft: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  linkedinDraft: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  sendResult: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  outreachEvents: Annotation({ reducer: (left, right) => [...left, ...right], default: () => [] }),
  errors: Annotation({ reducer: (left, right) => [...left, ...right], default: () => [] }),
})

async function loadSessionNode(state) {
  const session = await loadAnalysisSession(state.sessionId)
  const outputs = session.workflow_outputs ?? {}
  return {
    session,
    jobDescription: session.job_description ?? "",
    requirementProfile: outputs.requirement_profile ?? {},
  }
}

async function selectCandidateNode(state) {
  const selected = findCandidate(state.session, state.candidateId)
  if (!selected) {
    throw new Error("Candidate was not found in this session.")
  }
  return selected
}

async function retrieveMemoryNode(state) {
  const retrievedMemory = await retrieveOutreachMemory(state.sessionId, state.candidate)
  return { retrievedMemory }
}

async function classifyNode(state) {
  return {
    technicalAssessmentRequired: requiresTechnicalAssessment(state.requirementProfile),
  }
}

async function validateExamNode(state) {
  const examUrl = state.examUrl || process.env.OUTREACH_EXAM_URL || ""
  const result = await validateExamLink(examUrl)
  if (!result.ok) {
    return {
      examUrl,
      examLinkStatus: "invalid",
      sendResult: { status: "failed", reason: result.reason },
      errors: [{ node: "validate_exam_link", message: result.reason }],
    }
  }
  return { examUrl, examLinkStatus: "valid" }
}

async function composeTechnicalEmailNode(state) {
  const phoneCallUrl = state.phoneCallUrl || process.env.OUTREACH_PHONE_CALL_URL || ""
  return {
    phoneCallUrl,
    messageDraft: composeTechnicalAssessmentEmail({
      candidate: state.candidate,
      requirementProfile: state.requirementProfile,
      examUrl: state.examUrl,
      phoneCallUrl,
    }),
  }
}

async function composePhoneEmailNode(state) {
  const phoneCallUrl = state.phoneCallUrl || process.env.OUTREACH_PHONE_CALL_URL || ""
  return {
    phoneCallUrl,
    messageDraft: composePhoneBriefingEmail({
      candidate: state.candidate,
      requirementProfile: state.requirementProfile,
      phoneCallUrl,
    }),
  }
}

async function checkEmailDuplicateNode(state) {
  if (state.force || state.mode === "preview") return {}
  const duplicate = existingSuccessfulEvent(state.session, state.candidate, state.messageDraft.message_type, "email")
  if (!duplicate) return {}
  return {
    sendResult: {
      status: "confirmation_required",
      reason: "This candidate already has a successful email outreach event. Confirm resend before sending again.",
      duplicate_event_id: duplicate.event_id,
    },
  }
}

async function sendEmailNode(state) {
  if (state.sendResult?.status === "confirmation_required" || state.sendResult?.status === "failed") {
    return {}
  }
  const result = await sendEmail({
    to: state.candidate.email,
    subject: state.messageDraft.subject,
    text: state.messageDraft.text,
    mode: state.mode,
  })
  return { sendResult: result }
}

async function composeLinkedInNode(state) {
  return { linkedinDraft: composeLinkedInInvite({ candidate: state.candidate, requirementProfile: state.requirementProfile }) }
}

async function checkLinkedInDuplicateNode(state) {
  if (state.force || state.mode === "preview") return {}
  const duplicate = existingSuccessfulEvent(state.session, state.candidate, "linkedin_invite", "linkedin")
  if (!duplicate) return {}
  return {
    sendResult: {
      status: "confirmation_required",
      reason: "This candidate already has a successful LinkedIn outreach event. Confirm resend before preparing another invite.",
      duplicate_event_id: duplicate.event_id,
    },
  }
}

async function linkedInNode(state) {
  if (state.sendResult?.status === "confirmation_required") return {}
  const result = await sendOrSimulateLinkedIn({
    candidate: state.candidate,
    message: state.linkedinDraft.message,
    mode: state.mode,
  })
  return { sendResult: result }
}

async function persistNode(state) {
  if (state.sendResult?.status === "confirmation_required") return {}

  const isLinkedIn = state.channel === "linkedin"
  const draft = isLinkedIn ? state.linkedinDraft : state.messageDraft
  const event = await appendOutreachEvent(state.sessionId, {
    candidate_id: state.candidate.id,
    candidate_name: state.candidate.name,
    channel: state.channel,
    message_type: draft.message_type || (state.technicalAssessmentRequired ? "technical_assessment" : "phone_briefing"),
    recipient: isLinkedIn ? state.sendResult.linkedin_url : state.candidate.email,
    subject: draft.subject ?? "",
    status: state.sendResult.status || "failed",
    provider_message_id: state.sendResult.provider_message_id ?? "",
    exam_url: state.examUrl ?? "",
    exam_link_status: state.examLinkStatus,
    reason: state.sendResult.reason ?? "",
    linkedin_url: state.sendResult.linkedin_url ?? state.candidate.linkedin_url ?? "",
    message: isLinkedIn ? draft.message : draft.text,
  })
  return { outreachEvents: [event] }
}

function routeAfterClassify(state) {
  if (state.channel === "linkedin") return "compose_linkedin"
  return state.technicalAssessmentRequired ? "validate_exam_link" : "compose_phone_email"
}

function routeAfterExam(state) {
  return state.examLinkStatus === "valid" ? "compose_technical_email" : "persist_outreach_event"
}

const graph = new StateGraph(OutreachState)
  .addNode("load_session", loadSessionNode)
  .addNode("select_candidate", selectCandidateNode)
  .addNode("retrieve_memory", retrieveMemoryNode)
  .addNode("classify_jd_technical_need", classifyNode)
  .addNode("validate_exam_link", validateExamNode)
  .addNode("compose_technical_email", composeTechnicalEmailNode)
  .addNode("compose_phone_email", composePhoneEmailNode)
  .addNode("check_email_duplicate", checkEmailDuplicateNode)
  .addNode("send_email", sendEmailNode)
  .addNode("compose_linkedin", composeLinkedInNode)
  .addNode("check_linkedin_duplicate", checkLinkedInDuplicateNode)
  .addNode("send_or_simulate_linkedin", linkedInNode)
  .addNode("persist_outreach_event", persistNode)
  .addEdge(START, "load_session")
  .addEdge("load_session", "select_candidate")
  .addEdge("select_candidate", "retrieve_memory")
  .addEdge("retrieve_memory", "classify_jd_technical_need")
  .addConditionalEdges("classify_jd_technical_need", routeAfterClassify, {
    validate_exam_link: "validate_exam_link",
    compose_phone_email: "compose_phone_email",
    compose_linkedin: "compose_linkedin",
  })
  .addConditionalEdges("validate_exam_link", routeAfterExam, {
    compose_technical_email: "compose_technical_email",
    persist_outreach_event: "persist_outreach_event",
  })
  .addEdge("compose_technical_email", "check_email_duplicate")
  .addEdge("compose_phone_email", "check_email_duplicate")
  .addEdge("check_email_duplicate", "send_email")
  .addEdge("send_email", "persist_outreach_event")
  .addEdge("compose_linkedin", "check_linkedin_duplicate")
  .addEdge("check_linkedin_duplicate", "send_or_simulate_linkedin")
  .addEdge("send_or_simulate_linkedin", "persist_outreach_event")
  .addEdge("persist_outreach_event", END)
  .compile()

export async function runOutreachWorkflow(input) {
  return graph.invoke({
    sessionId: input.session_id,
    candidateId: input.candidate_id,
    channel: input.channel || "email",
    mode: input.mode || "preview",
    force: Boolean(input.force),
    examUrl: input.exam_url || process.env.OUTREACH_EXAM_URL || "",
    phoneCallUrl: input.phone_call_url || process.env.OUTREACH_PHONE_CALL_URL || "",
  })
}

export { requiresTechnicalAssessment }
