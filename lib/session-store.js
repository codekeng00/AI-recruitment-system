import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { randomUUID } from "node:crypto"

const DATA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "sessions")
const FEEDBACK_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "feedback")
const WORD_RE = /[a-z0-9+#.-]+/gi

async function ensureStore() {
  await mkdir(DATA_DIR, { recursive: true })
  await mkdir(FEEDBACK_DIR, { recursive: true })
}

function sessionPath(sessionId) {
  return path.join(DATA_DIR, `${sessionId}.json`)
}

function tokenize(text) {
  return (String(text ?? "").toLowerCase().match(WORD_RE) ?? [])
}

function chunkText(text, size = 900, overlap = 120) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim()
  if (!clean) return []
  const chunks = []
  let start = 0
  while (start < clean.length) {
    const end = Math.min(clean.length, start + size)
    chunks.push(clean.slice(start, end))
    if (end === clean.length) break
    start = Math.max(0, end - overlap)
  }
  return chunks
}

function buildChunks({ sessionId, jobDescription, resumes, result }) {
  const chunks = []
  const add = ({ text, docType, sourceFile, candidateId = "", candidateName = "" }) => {
    for (const chunk of chunkText(text)) {
      chunks.push({
        text: chunk,
        metadata: {
          session_id: sessionId,
          candidate_id: candidateId,
          candidate_name: candidateName,
          doc_type: docType,
          source_file: sourceFile,
          chunk_id: `${docType}-${chunks.length + 1}`,
        },
      })
    }
  }

  add({ text: jobDescription, docType: "job_description", sourceFile: "job_description" })

  resumes.forEach((resume, index) => {
    const candidate = result?.candidates?.[index] ?? result?.leaderboard?.[index] ?? {}
    add({
      text: resume.text,
      docType: "resume",
      sourceFile: resume.name ?? `resume-${index + 1}.txt`,
      candidateId: candidate.id ?? `candidate-${index + 1}`,
      candidateName: candidate.name ?? `Candidate ${index + 1}`,
    })
  })

  for (const candidate of result?.candidates ?? []) {
    add({
      text: candidate.raw_summary ?? "",
      docType: "parsed_resume",
      sourceFile: "resume_parser",
      candidateId: candidate.id ?? "",
      candidateName: candidate.name ?? "",
    })
  }

  for (const entry of result?.leaderboard ?? []) {
    add({
      text: JSON.stringify({
        name: entry.name,
        rank: entry.rank,
        scoring_breakdown: entry.scoring_breakdown,
        match_evidence: entry.match_evidence,
        missing_skills: entry.missing_skills,
        recommendation: entry.recommendation,
      }),
      docType: "score_evidence",
      sourceFile: "leaderboard",
      candidateId: entry.id ?? "",
      candidateName: entry.name ?? "",
    })
  }

  for (const guide of result?.interviewer_guides ?? []) {
    add({
      text: JSON.stringify(guide),
      docType: "interview_guide",
      sourceFile: "interviewer_guides",
      candidateName: guide.candidate_name ?? "",
    })
  }

  for (const evidence of result?.evidence_records ?? []) {
    add({
      text: evidence.text ?? "",
      docType: evidence.doc_type ?? "evidence",
      sourceFile: evidence.source_file ?? "evidence_store",
      candidateId: evidence.candidate_id ?? "",
      candidateName: evidence.candidate_name ?? "",
    })
  }

  add({ text: result?.report ?? "", docType: "report", sourceFile: "final_report" })
  return chunks
}

export async function saveAnalysisSession({ jobDescription, resumes, result }) {
  await ensureStore()
  const sessionId = result?.session_id || randomUUID()
  const now = new Date().toISOString()
  const session = {
    session_id: sessionId,
    created_at: now,
    updated_at: now,
    uploaded_files: resumes.map((resume, index) => ({
      name: resume.name ?? `resume-${index + 1}.txt`,
      upload_time: now,
      session_id: sessionId,
    })),
    input_resumes: resumes.map((resume, index) => ({
      name: resume.name ?? `resume-${index + 1}.txt`,
      text: resume.text ?? "",
    })),
    job_description: jobDescription,
    workflow_outputs: result,
    evidence_records: result?.evidence_records ?? [],
    chunks: buildChunks({ sessionId, jobDescription, resumes, result: { ...result, session_id: sessionId } }),
    chat_history: [],
  }
  session.workflow_outputs.session_id = sessionId
  await writeFile(sessionPath(sessionId), JSON.stringify(session, null, 2), "utf8")
  return session
}

export async function loadAnalysisSession(sessionId) {
  await ensureStore()
  const payload = await readFile(sessionPath(sessionId), "utf8")
  return JSON.parse(payload)
}

export async function appendChatHistory(sessionId, messages) {
  const session = await loadAnalysisSession(sessionId)
  session.chat_history = [...(session.chat_history ?? []), ...messages]
  session.updated_at = new Date().toISOString()
  await writeFile(sessionPath(sessionId), JSON.stringify(session, null, 2), "utf8")
}

export async function appendOutreachEvent(sessionId, event) {
  const session = await loadAnalysisSession(sessionId)
  const now = new Date().toISOString()
  const record = {
    event_id: event.event_id || randomUUID(),
    session_id: sessionId,
    created_at: event.created_at || now,
    ...event,
  }

  session.outreach_events = [...(session.outreach_events ?? []), record]
  session.workflow_outputs = {
    ...(session.workflow_outputs ?? {}),
    outreach_events: [...(session.workflow_outputs?.outreach_events ?? []), record],
  }
  session.updated_at = now
  session.chunks = [
    ...(session.chunks ?? []),
    {
      text: JSON.stringify(record),
      metadata: {
        session_id: sessionId,
        candidate_id: record.candidate_id ?? "",
        candidate_name: record.candidate_name ?? "",
        doc_type: "outreach_event",
        source_file: "outreach",
        chunk_id: `outreach-${session.outreach_events.length}`,
      },
    },
  ]

  await writeFile(sessionPath(sessionId), JSON.stringify(session, null, 2), "utf8")
  return record
}

function matchesFilters(chunk, filters = {}) {
  const meta = chunk.metadata ?? {}
  if (filters.docTypes?.length && !filters.docTypes.includes(meta.doc_type)) return false
  if (filters.candidateName) {
    const left = String(meta.candidate_name ?? "").toLowerCase()
    const right = String(filters.candidateName).toLowerCase()
    if (!left || !left.includes(right)) return false
  }
  return true
}

export async function retrieveSessionChunks(sessionId, question, limit = 8, filters = {}) {
  const session = await loadAnalysisSession(sessionId)
  const queryTerms = new Set(tokenize(question))
  const scored = (session.chunks ?? []).filter(chunk => matchesFilters(chunk, filters)).map(chunk => {
    const terms = tokenize(chunk.text)
    const overlap = terms.filter(term => queryTerms.has(term)).length
    const candidateBonus = chunk.metadata?.candidate_name &&
      String(question).toLowerCase().includes(String(chunk.metadata.candidate_name).toLowerCase())
      ? 8
      : 0
    const evidenceBonus = chunk.metadata?.doc_type && String(chunk.metadata.doc_type).includes("evidence") ? 2 : 0
    return { chunk, score: overlap + candidateBonus + evidenceBonus }
  })
  return scored
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(item => item.chunk)
}

export async function saveFeedbackRecord(record) {
  await ensureStore()
  const now = new Date().toISOString()
  const feedback = {
    feedback_id: record.feedback_id || randomUUID(),
    session_id: record.session_id || "",
    role: record.role || "",
    event_type: record.event_type || "recruiter_feedback",
    before: record.before ?? null,
    after: record.after ?? null,
    reason: record.reason || "",
    created_at: record.created_at || now,
    approved_for_config_change: false,
  }
  await writeFile(path.join(FEEDBACK_DIR, `${feedback.feedback_id}.json`), JSON.stringify(feedback, null, 2), "utf8")
  return feedback
}
