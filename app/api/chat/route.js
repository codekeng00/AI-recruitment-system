import { createOpenAI } from "@ai-sdk/openai"
import { streamText } from "ai"
import { runRecruitingWorkflow } from "@/lib/recruiting-workflow"
import { appendChatHistory, loadAnalysisSession, retrieveSessionChunks } from "@/lib/session-store"

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"

export const runtime = "nodejs"

const chutes = createOpenAI({
  baseURL: "https://llm.chutes.ai/v1",
  apiKey: process.env.CHUTES_API_KEY,
})

const SYSTEM_PROMPT = `You are a professional AI recruitment assistant.

The recruitment workflow has already been executed by a LangGraph pipeline with these agents:
1. JD Analyst Agent
2. Resume Ingestor Agent
3. Matcher & Scorer Agent
4. Interviewer Strategy Agent
5. Reporter Agent

Rules you must always follow:
- When answering about a specific candidate, only use information from that candidate's own resume section. Never mix information across candidates.
- Always cite the candidate's name when referencing their details.
- If you are unsure which candidate the user is referring to, ask for clarification before answering.
- Do not invent candidates, scores, or requirements that are not in the provided context.
- Base answers only on retrieved evidence chunks when they are provided.
- If retrieved evidence is missing or insufficient, say what is missing and ask a focused clarification question.
- End answers with a short "Sources:" line that names the candidate, document type, and source file used.
/no_think`

function classifyQuestion(question) {
  const q = String(question ?? "").toLowerCase()
  if (/\b(compare|versus|vs\.?|better than|between)\b/.test(q)) {
    return { type: "candidate_comparison", docTypes: ["score_evidence", "parsed_resume", "resume", "report"] }
  }
  if (/\b(rank|ranking|top|score|why.*first|leaderboard)\b/.test(q)) {
    return { type: "ranking_explanation", docTypes: ["score_evidence", "report"] }
  }
  if (/\b(email|invite|invitation|linkedin|outreach|sent|maildrop|exam link)\b/.test(q)) {
    return { type: "outreach_status", docTypes: ["outreach_event", "score_evidence", "job_description"] }
  }
  if (/\b(interview|question|probe|screen)\b/.test(q)) {
    return { type: "interview_preparation", docTypes: ["interview_guide", "score_evidence", "parsed_resume"] }
  }
  if (/\b(jd|job description|requirement|required|role)\b/.test(q)) {
    return { type: "jd_requirement", docTypes: ["job_description"] }
  }
  return { type: "candidate_detail", docTypes: ["parsed_resume", "resume", "score_evidence", "interview_guide"] }
}

function findMentionedCandidate(question, session) {
  const q = String(question ?? "").toLowerCase()
  const candidates = session?.workflow_outputs?.candidates ?? []
  return candidates.find(candidate => candidate?.name && q.includes(String(candidate.name).toLowerCase()))?.name ?? ""
}

function chatErrorMessage(error) {
  const status = error?.statusCode || error?.status
  const message = String(error?.message || "Chat response failed.")
  let detail = error?.data?.detail || error?.responseBody || error?.cause?.message || ""

  if (typeof detail === "string" && detail.trim().startsWith("{")) {
    try {
      detail = JSON.parse(detail)?.detail || detail
    } catch {
      // Keep the original detail when it is not valid JSON.
    }
  }

  if (status === 401) {
    return "Chat response failed: invalid or missing Chutes API key."
  }

  if (status === 402) {
    return `Chat response failed: ${detail || message}`
  }

  if (status === 429) {
    return "Chat response failed: rate limit exceeded. Please try again shortly."
  }

  return `Chat response failed: ${message}`
}

export async function POST(req) {
  const { messages, analysisReport, candidates, sessionId } = await req.json()
  const cleanMessages = messages.map(({ role, content }) => ({ role, content }))
  const latestQuestion = cleanMessages.at(-1)?.content ?? ""

  let workflowOutput = analysisReport
  if (!workflowOutput) {
    workflowOutput = await runRecruitingWorkflow(cleanMessages)
  }

  let evidenceContext = ""
  if (sessionId) {
    try {
      const session = await loadAnalysisSession(sessionId)
      const classification = classifyQuestion(latestQuestion)
      const candidateName = findMentionedCandidate(latestQuestion, session)
      const chunks = await retrieveSessionChunks(sessionId, latestQuestion, 8, {
        docTypes: classification.docTypes,
        candidateName: classification.type === "candidate_detail" ? candidateName : "",
      })
      if (chunks.length > 0) {
        evidenceContext = `\n\n--- Retrieval Plan ---\nquestion_type=${classification.type}\ncandidate_filter=${candidateName || "none"}\n\n--- Retrieved Evidence Chunks ---\n` + chunks
          .map((chunk, index) => {
            const meta = chunk.metadata ?? {}
            return [
              `[${index + 1}] candidate=${meta.candidate_name || "N/A"} doc_type=${meta.doc_type} source=${meta.source_file} chunk=${meta.chunk_id}`,
              chunk.text,
            ].join("\n")
          })
          .join("\n\n")
      }
      await appendChatHistory(sessionId, cleanMessages.slice(-1))
    } catch {
      evidenceContext = ""
    }
  }

  if (!evidenceContext && Array.isArray(candidates) && candidates.length > 0) {
    evidenceContext = "\n\n--- Candidate Evidence Fallback ---\n" + candidates
      .map((c, i) => `Candidate ${i + 1} (${c.name ?? "Unknown"}):\n${c.raw_summary ?? ""}`)
      .join("\n\n")
  }

  const result = streamText({
    model: chutes("google/gemma-4-31B-turbo-TEE"),
    system: `${SYSTEM_PROMPT}\n\n--- Recruitment Analysis Summary ---\n${workflowOutput}${evidenceContext}`,
    messages: cleanMessages,
  })

  return result.toDataStreamResponse({
    sendUsage: false,
    getErrorMessage: chatErrorMessage,
  })
}
