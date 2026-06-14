import { getCloudflareContext } from "@opennextjs/cloudflare"
import { NextResponse } from "next/server"
import { appendChatHistory, loadAnalysisSession, retrieveSessionChunks } from "@/lib/session-store"

export const dynamic = "force-dynamic"

const SYSTEM_PROMPT = `You are a recruitment evidence assistant.
Answer only from the supplied evidence. Cite evidence as [1], [2], and so on.
Never mix facts between candidates. If evidence is missing, say so directly.
When comparing candidates, use a concise table or bullets.
Match the user's language. End with a Sources line.`

function evidenceText(chunks) {
  return chunks.map((chunk, index) => {
    const metadata = chunk.metadata ?? {}
    return `[${index + 1}] candidate=${metadata.candidate_name || "N/A"} type=${metadata.doc_type} source=${metadata.source_file}\n${chunk.text}`
  }).join("\n\n")
}

export async function POST(request) {
  try {
    const {
      messages = [],
      sessionId,
      analysisReport,
      candidates,
      activeCandidateName,
    } = await request.json()
    const cleanMessages = messages
      .filter(message => ["user", "assistant"].includes(message.role))
      .map(message => ({ role: message.role, content: String(message.content ?? "") }))
    const question = cleanMessages.at(-1)?.content ?? ""

    let context = String(analysisReport ?? "")
    if (sessionId) {
      const session = await loadAnalysisSession(sessionId)
      const chunks = await retrieveSessionChunks(sessionId, question, 10, {
        candidateName: activeCandidateName || "",
      })
      context = `${session.workflow_outputs?.report ?? ""}\n\n${evidenceText(chunks.length ? chunks : session.chunks.slice(0, 10))}`
      await appendChatHistory(sessionId, cleanMessages.slice(-1))
    } else if (!context && Array.isArray(candidates)) {
      context = candidates.map(candidate => JSON.stringify(candidate)).join("\n")
    }

    const { env } = getCloudflareContext()
    const response = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\nEvidence:\n${context.slice(0, 50000)}` },
        ...cleanMessages.slice(-8),
      ],
      max_tokens: 900,
    })
    const answer = String(response.response ?? "I could not generate an answer from the available evidence.")
    return NextResponse.json({ answer })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Chat response failed." },
      { status: 500 },
    )
  }
}
