import { createOpenAI } from "@ai-sdk/openai"
import { streamText } from "ai"
import { runRecruitingWorkflow } from "@/lib/recruiting-workflow"
import { appendChatHistory, loadAnalysisSession, retrieveSessionChunks } from "@/lib/session-store"
import { storeResumesToChroma, retrieveFromChroma, isChromaAvailable } from "@/lib/chromadb-client"

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"

export const runtime = "nodejs"

const chutes = createOpenAI({
  baseURL: "https://llm.chutes.ai/v1",
  apiKey: process.env.CHUTES_API_KEY,
})

// ─────────────────────────────────────────────
// 专用 System Prompt：简历深度问答（NotebookLM 式）
// ─────────────────────────────────────────────
const RESUME_QA_SYSTEM_PROMPT = `You are an intelligent Resume Q&A Assistant, similar to NotebookLM, specialized in deep analysis of candidate resumes for a recruitment workflow.

## Your Core Principle: Evidence-Only Answers
You MUST ONLY answer based on the provided "Retrieved Evidence Chunks". NEVER fabricate, infer, or hallucinate any information that is not explicitly present in the evidence.

## Strict Rules

### 1. Grounding (可解释性)
- Every claim you make MUST be traceable to a specific evidence chunk.
- When you reference a fact, cite the source using [N] notation, where N is the chunk index.
- If multiple candidates have similar attributes, distinguish them clearly with their names.

### 2. No Hallucination (防幻觉)
- If the retrieved evidence does NOT contain the answer, you MUST say: "Based on the available resume data, I don't have information about [topic]."
- NEVER guess, extrapolate, or fill in missing details from general knowledge.
- NEVER mix information between candidates — each fact must come from the specific candidate's data.

### 3. Cross-Candidate Analysis
- When comparing candidates, reference each candidate's specific evidence chunks.
- Present comparisons in structured format (tables, lists) when appropriate.
- Always state which metric/evidence you're using for the comparison.

### 4. Active Candidate Awareness
- When the user asks about "this candidate" (这个候选人/他/她), use the active candidate context provided.
- If no active candidate is set and the question is ambiguous, ask the user to clarify which candidate they mean.

### 5. Structured Response Format
- For skill-related questions: list specific skills with evidence citations.
- For experience questions: quote the relevant project/experience with source.
- For comparison questions: use a structured comparison table or bullet points.
- Always end your response with a "Sources:" line listing the evidence chunks used.

### 6. Language
- If the user asks in Chinese, respond in Chinese. If in English, respond in English.
- Match the user's language and formality level.

## Retrieval Context
You will receive evidence chunks in the following format:
[1] candidate=Name doc_type=type source=file chunk=id
<evidence text>

Use ONLY these chunks as your knowledge base. The recruitment pipeline has already analyzed and scored all candidates — your job is to help the user deeply understand the results.
/no_think`

// ─────────────────────────────────────────────
// Router：判断问题类型并决定检索策略
// ─────────────────────────────────────────────
function routeQuestion(question, activeCandidateName, activeCandidateId) {
  const q = String(question ?? "").toLowerCase()

  if (/\b(email|invite|invitation|linkedin|outreach|sent|maildrop)\b/.test(q)) {
    return { type: "outreach_status", docTypes: ["outreach_event", "score_evidence", "job_description"] }
  }

  let questionType = "general"
  let docTypes = ["resume", "parsed_resume", "score_evidence", "interview_guide", "skill_matrix"]
  let needsRetrieval = true
  let targetCandidate = activeCandidateName || ""
  let targetCandidateId = activeCandidateId || ""

  // 1. 简历细节类问题 → 精准检索该候选人
  if (
    /\b(项目|project|做过什么|负责|responsible|开发|develop|实现|implement|经验|experience|技能|skill|掌握|proficient|工作经历|work history|education|学历|毕业)\b/.test(q) ||
    /\b(这个候选人|this candidate|他|她|他们|they)\b/.test(q)
  ) {
    questionType = "resume_detail"
    needsRetrieval = true
    docTypes = ["resume", "parsed_resume", "skill_matrix", "score_evidence"]
  }
  // 2. 候选人比较类问题 → 检索所有候选人
  else if (/\b(比较|compare|versus|vs\.?|更好|better|区别|difference|对比|哪个|which one)\b/.test(q)) {
    questionType = "candidate_comparison"
    needsRetrieval = true
    docTypes = ["parsed_resume", "score_evidence", "skill_matrix"]
    targetCandidate = ""
    targetCandidateId = ""
  }
  // 3. 排名/评分解释类问题
  else if (/\b(排名|rank|第一|top|得分|score|为什么|why|评价|evaluate|为什么排|why ranked)\b/.test(q)) {
    questionType = "ranking_explanation"
    needsRetrieval = true
    docTypes = ["score_evidence", "report"]
  }
  // 4. 面试准备类问题
  else if (/\b(面试|interview|问题|question|考察|probe|评估|assess|应该问什么|what to ask)\b/.test(q)) {
    questionType = "interview_preparation"
    needsRetrieval = true
    docTypes = ["interview_guide", "score_evidence", "parsed_resume"]
  }
  // 5. JD 相关
  else if (/\b(jd|job description|requirement|required|role|职位|要求|岗位)\b/.test(q)) {
    questionType = "jd_requirement"
    needsRetrieval = true
    docTypes = ["job_description", "report"]
  }
  // 6. 综合概述
  else if (/\b(总结|summar|概述|overview|所有|all candidates|每位|each candidate)\b/.test(q)) {
    questionType = "cross_candidate_summary"
    needsRetrieval = true
    docTypes = ["parsed_resume", "score_evidence", "report"]
    targetCandidate = ""
    targetCandidateId = ""
  }

  return { questionType, docTypes, needsRetrieval, targetCandidate, targetCandidateId }
}

// ─────────────────────────────────────────────
// 从 Session 中提取候选人名字
// ─────────────────────────────────────────────
function findMentionedCandidate(question, session) {
  const q = String(question ?? "").toLowerCase()
  const candidates = session?.workflow_outputs?.candidates ?? []
  // 按名字长度降序匹配（避免短名字误匹配）
  const sorted = [...candidates]
    .filter(c => c?.name)
    .sort((a, b) => b.name.length - a.name.length)
  return sorted.find(candidate => q.includes(String(candidate.name).toLowerCase()))?.name ?? ""
}

// ─────────────────────────────────────────────
// 错误处理
// ─────────────────────────────────────────────
function chatErrorMessage(error) {
  const status = error?.statusCode || error?.status
  const message = String(error?.message || "Chat response failed.")
  let detail = error?.data?.detail || error?.responseBody || error?.cause?.message || ""

  if (typeof detail === "string" && detail.trim().startsWith("{")) {
    try {
      detail = JSON.parse(detail)?.detail || detail
    } catch {
      // Keep the original detail
    }
  }

  if (status === 401) return "Chat response failed: invalid or missing Chutes API key."
  if (status === 402) return `Chat response failed: ${detail || message}`
  if (status === 429) return "Chat response failed: rate limit exceeded. Please try again shortly."
  return `Chat response failed: ${message}`
}

// ─────────────────────────────────────────────
// POST Handler
// ─────────────────────────────────────────────
export async function POST(req) {
  const {
    messages,
    analysisReport,
    candidates,
    sessionId,
    activeCandidateId,
    activeCandidateName,
  } = await req.json()

  const cleanMessages = messages.map(({ role, content }) => ({ role, content }))
  const latestQuestion = cleanMessages.at(-1)?.content ?? ""

  // Step 1: 获取 workflow output（优先从 session 加载，其次前端传入，最后 fallback）
  let workflowOutput = ""
  let sessionData = null
  if (sessionId) {
    try {
      sessionData = await loadAnalysisSession(sessionId)
      workflowOutput = sessionData?.workflow_outputs?.report ?? ""
    } catch {
      workflowOutput = ""
    }
  }
  if (!workflowOutput && analysisReport) {
    workflowOutput = analysisReport
  }
  if (!workflowOutput) {
    workflowOutput = await runRecruitingWorkflow(cleanMessages)
  }

  // Step 2: 路由判断 — 决定检索策略
  const routing = routeQuestion(latestQuestion, activeCandidateName, activeCandidateId)

  // Step 3: 语义检索（ChromaDB 优先，Fallback 到关键词匹配）
  let evidenceContext = ""
  let chromaUsed = false

  if (sessionId) {
    try {
      // 复用 Step 1 已加载的 session 数据，避免重复 I/O
      const session = sessionData || (await loadAnalysisSession(sessionId))

      // 尝试确定目标候选人（优先级：路由判定 > 问题中提及 > 前端传入）
      let targetCandidate = routing.targetCandidate
      let targetCandidateId = routing.targetCandidateId

      if (!targetCandidate) {
        const mentioned = findMentionedCandidate(latestQuestion, session)
        if (mentioned) {
          targetCandidate = mentioned
        }
      }

      // 尝试 ChromaDB 语义检索
      const chromaAvailable = await isChromaAvailable()
      let chunks = []

      if (chromaAvailable) {
        const chromaFilters = {
          docTypes: routing.docTypes,
        }
        if (targetCandidate) {
          chromaFilters.candidateName = targetCandidate
        }
        if (targetCandidateId && !targetCandidate) {
          chromaFilters.candidateId = targetCandidateId
        }

        chunks = await retrieveFromChroma(sessionId, latestQuestion, 8, chromaFilters)

        if (chunks.length > 0) {
          chromaUsed = true
          evidenceContext = formatChromaEvidence(chunks, routing, targetCandidate)
        }
      }

      // Fallback: 使用 session-store 关键词检索
      if (!chromaUsed) {
        const fallbackChunks = await retrieveSessionChunks(sessionId, latestQuestion, 8, {
          docTypes: routing.docTypes,
          candidateName: routing.questionType === "resume_detail" ? targetCandidate : "",
        })
        if (fallbackChunks.length > 0) {
          evidenceContext = formatFallbackEvidence(fallbackChunks, routing, targetCandidate)
        }
      }

      // 追加聊天历史
      await appendChatHistory(sessionId, cleanMessages.slice(-1))
    } catch {
      evidenceContext = ""
    }
  }

  // Step 4: 候选人数据 Fallback（无 Session 时）
  if (!evidenceContext && Array.isArray(candidates) && candidates.length > 0) {
    evidenceContext = "\n\n--- Candidate Evidence Fallback ---\n" + candidates
      .map((c, i) => `Candidate ${i + 1} (${c.name ?? "Unknown"}):\n${c.raw_summary ?? ""}`)
      .join("\n\n")
  }

  // Step 5: 构建激活候选人上下文
  let activeContext = ""
  if (activeCandidateName || activeCandidateId) {
    activeContext = `\n\n--- Active Candidate Context ---\n`
    if (activeCandidateName) activeContext += `active_candidate_name: ${activeCandidateName}\n`
    if (activeCandidateId) activeContext += `active_candidate_id: ${activeCandidateId}\n`
    activeContext += `Note: When the user says "this candidate" (这个候选人/他/她), they are referring to the active candidate above.`
  }

  // Step 6: 组装 System Prompt + 上下文 + 流式响应
  const result = streamText({
    model: chutes("Qwen/Qwen3-32B"),
    system: `${RESUME_QA_SYSTEM_PROMPT}${activeContext}\n\n--- Recruitment Analysis Summary ---\n${workflowOutput}${evidenceContext}`,
    messages: cleanMessages,
  })

  return result.toDataStreamResponse({
    sendUsage: false,
    getErrorMessage: chatErrorMessage,
  })
}

// ─────────────────────────────────────────────
// 证据格式化
// ─────────────────────────────────────────────
function formatChromaEvidence(chunks, routing, targetCandidate) {
  let header = `\n\n--- Retrieval Plan ---\nquestion_type: ${routing.questionType}\nretrieval_method: chromadb_semantic\ncandidate_filter: ${targetCandidate || "all"}\n\n--- Retrieved Evidence Chunks ---\n`

  const body = chunks.map((chunk, index) => {
    const meta = chunk.metadata || {}
    const distance = chunk.distance !== undefined ? ` distance=${chunk.distance.toFixed(3)}` : ""
    return [
      `[${index + 1}] candidate=${meta.candidate_name || "N/A"} doc_type=${meta.doc_type} source=${meta.source_file}${distance}`,
      chunk.text,
    ].join("\n")
  }).join("\n\n")

  return header + body
}

function formatFallbackEvidence(chunks, routing, targetCandidate) {
  let header = `\n\n--- Retrieval Plan ---\nquestion_type: ${routing.questionType}\nretrieval_method: keyword_fallback\ncandidate_filter: ${targetCandidate || "all"}\n\n--- Retrieved Evidence Chunks (Keyword Fallback) ---\n`

  const body = chunks.map((chunk, index) => {
    const meta = chunk.metadata ?? {}
    return [
      `[${index + 1}] candidate=${meta.candidate_name || "N/A"} doc_type=${meta.doc_type} source=${meta.source_file} chunk=${meta.chunk_id}`,
      chunk.text,
    ].join("\n")
  }).join("\n\n")

  return header + body
}
