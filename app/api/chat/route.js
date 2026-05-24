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

Return the provided workflow output clearly and faithfully in English.
Do not invent candidates, scores, or requirements that are not in the workflow output.
/no_think`

export async function POST(req) {
  const { messages } = await req.json()
  const cleanMessages = messages.map(({ role, content }) => ({ role, content }))
  const workflowOutput = await runRecruitingWorkflow(cleanMessages)

  const result = streamText({
    model: chutes("Qwen/Qwen3-32B-TEE"),
    system: SYSTEM_PROMPT,
    prompt: `Workflow output:\n\n${workflowOutput}`,
  })

  return result.toDataStreamResponse({ sendUsage: false })
}
