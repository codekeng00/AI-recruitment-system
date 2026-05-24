import { createOpenAI } from "@ai-sdk/openai"
import { streamText } from "ai"
import { runRecruitingWorkflow } from "@/lib/recruiting-workflow"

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
/no_think`

export async function POST(req) {
  const { messages, analysisReport, candidates } = await req.json()
  const cleanMessages = messages.map(({ role, content }) => ({ role, content }))

  let workflowOutput = analysisReport
  if (!workflowOutput) {
    workflowOutput = await runRecruitingWorkflow(cleanMessages)
  }

  let resumeContext = ""
  if (Array.isArray(candidates) && candidates.length > 0) {
    resumeContext = "\n\n--- Full Resume Texts ---\n" + candidates
      .map((c, i) => `Candidate ${i + 1} (${c.name ?? "Unknown"}):\n${c.raw_summary ?? ""}`)
      .join("\n\n")
  }

  const result = streamText({
    model: chutes("Qwen/Qwen3-32B-TEE"),
    system: `${SYSTEM_PROMPT}\n\n--- Recruitment Analysis ---\n${workflowOutput}${resumeContext}`,
    messages: cleanMessages,
  })

  return result.toDataStreamResponse({ sendUsage: false })
}
