import { Document } from "@langchain/core/documents"
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter"
import { retrieveSessionChunks } from "@/lib/session-store"

export async function buildOutreachDocuments(session, candidate) {
  const sessionId = session?.session_id ?? ""
  const candidateId = candidate?.id ?? ""
  const candidateName = candidate?.name ?? ""
  const docs = [
    new Document({
      pageContent: session?.job_description ?? "",
      metadata: { session_id: sessionId, candidate_id: "", candidate_name: "", doc_type: "job_description" },
    }),
    new Document({
      pageContent: JSON.stringify(candidate ?? {}),
      metadata: { session_id: sessionId, candidate_id: candidateId, candidate_name: candidateName, doc_type: "score_evidence" },
    }),
    ...((session?.outreach_events ?? []).map(event => new Document({
      pageContent: JSON.stringify(event),
      metadata: {
        session_id: sessionId,
        candidate_id: event.candidate_id ?? "",
        candidate_name: event.candidate_name ?? "",
        doc_type: "outreach_event",
        channel: event.channel ?? "",
        event_status: event.status ?? "",
      },
    }))),
  ].filter(doc => doc.pageContent)

  const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 900, chunkOverlap: 120 })
  return splitter.splitDocuments(docs)
}

export async function retrieveOutreachMemory(sessionId, candidate) {
  const question = [
    "outreach invitation email linkedin exam score evidence job description",
    candidate?.name ?? "",
    candidate?.id ?? "",
  ].join(" ")

  return retrieveSessionChunks(sessionId, question, 10, {
    docTypes: ["outreach_event", "score_evidence", "parsed_resume", "interview_guide", "job_description"],
  })
}
