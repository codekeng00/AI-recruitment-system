import { getCloudflareContext } from "@opennextjs/cloudflare"

const WORD_RE = /[a-z0-9+#.-]+/gi

function database() {
  return getCloudflareContext().env.DB
}

function tokenize(text) {
  return String(text ?? "").toLowerCase().match(WORD_RE) ?? []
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
    const candidate = result?.candidates?.[index] ?? {}
    add({
      text: resume.text,
      docType: "resume",
      sourceFile: resume.name ?? `resume-${index + 1}`,
      candidateId: candidate.id ?? `candidate-${index + 1}`,
      candidateName: candidate.name ?? `Candidate ${index + 1}`,
    })
  })

  for (const candidate of result?.candidates ?? []) {
    add({
      text: candidate.raw_summary ?? "",
      docType: "parsed_resume",
      sourceFile: candidate.source_file ?? "resume_parser",
      candidateId: candidate.id ?? "",
      candidateName: candidate.name ?? "",
    })
  }
  for (const entry of result?.leaderboard ?? []) {
    add({
      text: JSON.stringify(entry),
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
  add({ text: result?.report ?? "", docType: "report", sourceFile: "final_report" })
  return chunks
}

async function writeSession(session) {
  await database()
    .prepare(`
      INSERT INTO sessions (session_id, created_at, updated_at, payload)
      VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(session_id) DO UPDATE SET
        updated_at = excluded.updated_at,
        payload = excluded.payload
    `)
    .bind(session.session_id, session.created_at, session.updated_at, JSON.stringify(session))
    .run()
}

export async function saveAnalysisSession({ jobDescription, resumes, result }) {
  const sessionId = result?.session_id || crypto.randomUUID()
  const previous = await database()
    .prepare("SELECT payload FROM sessions WHERE session_id = ?1")
    .bind(sessionId)
    .first()
  const existing = previous?.payload ? JSON.parse(previous.payload) : null
  const now = new Date().toISOString()
  const workflowOutputs = { ...result, session_id: sessionId }
  const session = {
    session_id: sessionId,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    uploaded_files: resumes.map(resume => ({ name: resume.name, upload_time: now, session_id: sessionId })),
    input_resumes: resumes,
    job_description: jobDescription,
    workflow_outputs: workflowOutputs,
    chunks: buildChunks({ sessionId, jobDescription, resumes, result: workflowOutputs }),
    chat_history: existing?.chat_history ?? [],
    outreach_events: existing?.outreach_events ?? [],
  }
  await writeSession(session)
  return session
}

export async function loadAnalysisSession(sessionId) {
  const row = await database()
    .prepare("SELECT payload FROM sessions WHERE session_id = ?1")
    .bind(sessionId)
    .first()
  if (!row?.payload) throw new Error("Analysis session was not found.")
  return JSON.parse(row.payload)
}

export async function appendChatHistory(sessionId, messages) {
  const session = await loadAnalysisSession(sessionId)
  session.chat_history = [...(session.chat_history ?? []), ...messages]
  session.updated_at = new Date().toISOString()
  await writeSession(session)
}

export async function appendOutreachEvent(sessionId, event) {
  const session = await loadAnalysisSession(sessionId)
  const record = {
    event_id: event.event_id || crypto.randomUUID(),
    session_id: sessionId,
    created_at: event.created_at || new Date().toISOString(),
    ...event,
  }
  session.outreach_events = [...(session.outreach_events ?? []), record]
  session.workflow_outputs.outreach_events = [...(session.workflow_outputs?.outreach_events ?? []), record]
  session.updated_at = new Date().toISOString()
  session.chunks.push({
    text: JSON.stringify(record),
    metadata: {
      session_id: sessionId,
      candidate_id: record.candidate_id ?? "",
      candidate_name: record.candidate_name ?? "",
      doc_type: "outreach_event",
      source_file: "outreach",
      chunk_id: `outreach-${session.outreach_events.length}`,
    },
  })
  await writeSession(session)
  return record
}

function matchesFilters(chunk, filters) {
  const metadata = chunk.metadata ?? {}
  if (filters.docTypes?.length && !filters.docTypes.includes(metadata.doc_type)) return false
  if (filters.candidateName) {
    return String(metadata.candidate_name ?? "").toLowerCase().includes(String(filters.candidateName).toLowerCase())
  }
  return true
}

export async function retrieveSessionChunks(sessionId, question, limit = 8, filters = {}) {
  const session = await loadAnalysisSession(sessionId)
  const queryTerms = new Set(tokenize(question))
  return (session.chunks ?? [])
    .filter(chunk => matchesFilters(chunk, filters))
    .map(chunk => {
      const overlap = tokenize(chunk.text).filter(term => queryTerms.has(term)).length
      const candidateBonus = chunk.metadata?.candidate_name &&
        String(question).toLowerCase().includes(String(chunk.metadata.candidate_name).toLowerCase()) ? 8 : 0
      return { chunk, score: overlap + candidateBonus }
    })
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(item => item.chunk)
}

export async function saveFeedbackRecord(record) {
  const feedback = {
    feedback_id: record.feedback_id || crypto.randomUUID(),
    session_id: record.session_id || "",
    event_type: record.event_type || "recruiter_feedback",
    reason: record.reason || "",
    before: record.before ?? null,
    after: record.after ?? null,
    created_at: record.created_at || new Date().toISOString(),
  }
  await database()
    .prepare("INSERT INTO feedback (feedback_id, session_id, created_at, payload) VALUES (?1, ?2, ?3, ?4)")
    .bind(feedback.feedback_id, feedback.session_id, feedback.created_at, JSON.stringify(feedback))
    .run()
  return feedback
}
