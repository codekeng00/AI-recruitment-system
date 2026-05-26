/**
 * ChromaDB 客户端模块 - 简历语义检索（NotebookLM 式深度问答核心）
 *
 * 功能：
 * 1. 将简历文本按候选人分块后向量化存入 ChromaDB
 * 2. 基于 Top-K 语义检索返回最相关的简历原文片段
 * 3. 支持按候选人、文档类型过滤
 * 4. 包含 fallback 到 session-store 关键词检索的降级机制
 */
import path from "path"
import fs from "fs/promises"

const COLLECTION_PREFIX = "recruit_session"

// Lazy-loaded ChromaDB client (singleton)
let chromaClient = null
let chromaAvailable = null // null = not checked yet

/**
 * 初始化 ChromaDB 客户端（与 recruiting-workflow.js 共用同一服务器）
 */
async function getChromaClient() {
  if (chromaAvailable !== null) {
    return chromaAvailable ? chromaClient : null
  }

  try {
    const { ChromaClient } = await import("chromadb")
    const chromaUrl = process.env.CHROMA_URL ?? "http://localhost:8000"
    chromaClient = new ChromaClient({ path: chromaUrl })
    // 测试连接是否可用
    await chromaClient.heartbeat()
    chromaAvailable = true
    console.log("[ChromaDB] Client connected to", chromaUrl)
    return chromaClient
  } catch (err) {
    console.warn("[ChromaDB] chromadb server not available, will use fallback retrieval:", err.message)
    chromaAvailable = false
    return null
  }
}

/**
 * 获取或创建一个 Session 对应的 Collection
 */
async function getOrCreateCollection(sessionId) {
  const client = await getChromaClient()
  if (!client) return null

  const collectionName = `${COLLECTION_PREFIX}_${sessionId.replace(/[^a-zA-Z0-9_-]/g, "_")}`

  try {
    return await client.getOrCreateCollection({ name: collectionName })
  } catch (err) {
    console.warn("[ChromaDB] Failed to get/create collection:", err.message)
    return null
  }
}

/**
 * 将简历数据存入 ChromaDB（在 analyze 完成后调用）
 *
 * @param {string} sessionId - 分析会话 ID
 * @param {Array<{name: string, text: string, candidateId: string, candidateName: string}>} resumes - 简历列表
 * @param {string} jobDescription - JD 文本
 * @param {object} workflowOutputs - 工作流输出（含 candidates、leaderboard 等）
 */
export async function storeResumesToChroma(sessionId, resumes, jobDescription, workflowOutputs = {}) {
  const collection = await getOrCreateCollection(sessionId)
  if (!collection) return false

  const documents = []
  const metadatas = []
  const ids = []
  let chunkIndex = 0

  // 1. 存储 JD
  const jdChunks = chunkText(jobDescription, 800, 100)
  for (const chunk of jdChunks) {
    chunkIndex++
    documents.push(chunk)
    metadatas.push({
      session_id: sessionId,
      candidate_id: "",
      candidate_name: "",
      doc_type: "job_description",
      source_file: "job_description",
    })
    ids.push(`jd-${chunkIndex}`)
  }

  // 2. 存储每份简历的原文（按候选人分块）
  for (const resume of resumes) {
    const resumeChunks = chunkText(resume.text, 800, 100)
    for (const chunk of resumeChunks) {
      chunkIndex++
      documents.push(chunk)
      metadatas.push({
        session_id: sessionId,
        candidate_id: resume.candidateId || "",
        candidate_name: resume.candidateName || "",
        doc_type: "resume",
        source_file: resume.name || "unknown",
      })
      ids.push(`resume-${resume.candidateId || chunkIndex}-${chunkIndex}`)
    }
  }

  // 3. 存储解析后的候选人结构化数据
  const candidates = workflowOutputs.candidates || []
  for (const candidate of candidates) {
    if (candidate.raw_summary) {
      chunkIndex++
      documents.push(candidate.raw_summary)
      metadatas.push({
        session_id: sessionId,
        candidate_id: candidate.id || "",
        candidate_name: candidate.name || "",
        doc_type: "parsed_resume",
        source_file: "resume_parser",
      })
      ids.push(`parsed-${candidate.id || chunkIndex}-${chunkIndex}`)
    }
    // 存储 skill_matrix 作为结构化 JSON
    if (candidate.skill_matrix && Object.keys(candidate.skill_matrix).length > 0) {
      chunkIndex++
      documents.push(JSON.stringify(candidate.skill_matrix))
      metadatas.push({
        session_id: sessionId,
        candidate_id: candidate.id || "",
        candidate_name: candidate.name || "",
        doc_type: "skill_matrix",
        source_file: "resume_parser",
      })
      ids.push(`skills-${candidate.id || chunkIndex}-${chunkIndex}`)
    }
  }

  // 4. 存储评分证据
  const leaderboard = workflowOutputs.leaderboard || []
  for (const entry of leaderboard) {
    chunkIndex++
    documents.push(JSON.stringify({
      name: entry.name,
      rank: entry.rank,
      scoring_breakdown: entry.scoring_breakdown,
      match_evidence: entry.match_evidence,
      missing_skills: entry.missing_skills,
      recommendation: entry.recommendation,
    }))
    metadatas.push({
      session_id: sessionId,
      candidate_id: entry.id || "",
      candidate_name: entry.name || "",
      doc_type: "score_evidence",
      source_file: "leaderboard",
    })
    ids.push(`score-${entry.id || chunkIndex}-${chunkIndex}`)
  }

  // 5. 存储面试指南
  const interviewerGuides = workflowOutputs.interviewer_guides || []
  for (const guide of interviewerGuides) {
    chunkIndex++
    documents.push(JSON.stringify(guide))
    metadatas.push({
      session_id: sessionId,
      candidate_id: "",
      candidate_name: guide.candidate_name || "",
      doc_type: "interview_guide",
      source_file: "interviewer_guides",
    })
    ids.push(`guide-${chunkIndex}`)
  }

  // 6. 存储报告
  const report = workflowOutputs.report || ""
  if (report) {
    const reportChunks = chunkText(report, 800, 100)
    for (const chunk of reportChunks) {
      chunkIndex++
      documents.push(chunk)
      metadatas.push({
        session_id: sessionId,
        candidate_id: "",
        candidate_name: "",
        doc_type: "report",
        source_file: "final_report",
      })
      ids.push(`report-${chunkIndex}`)
    }
  }

  if (documents.length === 0) {
    console.warn("[ChromaDB] No documents to store for session", sessionId)
    return false
  }

  try {
    // 分批添加（ChromaDB 单次添加限制）
    const BATCH_SIZE = 100
    for (let i = 0; i < documents.length; i += BATCH_SIZE) {
      const batchDocs = documents.slice(i, i + BATCH_SIZE)
      const batchMetas = metadatas.slice(i, i + BATCH_SIZE)
      const batchIds = ids.slice(i, i + BATCH_SIZE)
      await collection.upsert({
        ids: batchIds,
        documents: batchDocs,
        metadatas: batchMetas,
      })
    }
    console.log(`[ChromaDB] Stored ${documents.length} chunks for session ${sessionId}`)
    return true
  } catch (err) {
    console.error("[ChromaDB] Failed to store documents:", err.message)
    return false
  }
}

/**
 * 从 ChromaDB 进行语义检索（Top-K）
 *
 * @param {string} sessionId - 分析会话 ID
 * @param {string} query - 用户问题
 * @param {number} topK - 返回的最大结果数
 * @param {object} filters - 过滤条件 { docTypes, candidateName, candidateId }
 * @returns {Promise<Array<{text: string, metadata: object, distance: number}>>}
 */
export async function retrieveFromChroma(sessionId, query, topK = 8, filters = {}) {
  const collection = await getOrCreateCollection(sessionId)
  if (!collection) return []

  try {
    const queryArgs = {
      queryTexts: [query],
      nResults: topK,
    }

    // 构建 ChromaDB where 过滤条件
    const whereConditions = []
    if (filters.docTypes && filters.docTypes.length > 0) {
      whereConditions.push({ doc_type: { $in: filters.docTypes } })
    }
    if (filters.candidateName) {
      whereConditions.push({ candidate_name: { $eq: filters.candidateName } })
    }
    if (filters.candidateId) {
      whereConditions.push({ candidate_id: { $eq: filters.candidateId } })
    }

    if (whereConditions.length === 1) {
      queryArgs.where = whereConditions[0]
    } else if (whereConditions.length > 1) {
      queryArgs.where = { $and: whereConditions }
    }

    const results = await collection.query(queryArgs)

    if (!results || !results.documents || !results.documents[0]) return []

    return results.documents[0].map((doc, i) => ({
      text: doc,
      metadata: results.metadatas?.[0]?.[i] || {},
      distance: results.distances?.[0]?.[i] ?? 0,
    }))
  } catch (err) {
    console.error("[ChromaDB] Query failed:", err.message)
    return []
  }
}

/**
 * 检查 ChromaDB 是否可用
 */
export async function isChromaAvailable() {
  const client = await getChromaClient()
  return client !== null
}

/**
 * 将文本分块（带重叠）
 */
function chunkText(text, size = 800, overlap = 100) {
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
