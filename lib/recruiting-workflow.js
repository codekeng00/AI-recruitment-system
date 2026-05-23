import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { JsonOutputParser, StringOutputParser } from "@langchain/core/output_parsers"
import { PromptTemplate } from "@langchain/core/prompts"
import { ChatOpenAI } from "@langchain/openai"
import { ChromaClient } from "chromadb"

const VECTOR_SIZE = 384
const COLLECTION_NAME = "candidate_profiles"

const WorkflowState = Annotation.Root({
  messages: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  jobDescription: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  resumeTexts: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  requirementProfile: Annotation({ reducer: (_left, right) => right, default: () => ({}) }),
  candidates: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  leaderboard: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  interviewerGuides: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  report: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  vectorStoreStatus: Annotation({ reducer: (_left, right) => right, default: () => "not_started" }),
})

function createModel() {
  return new ChatOpenAI({
    apiKey: process.env.CHUTES_API_KEY,
    configuration: { baseURL: "https://llm.chutes.ai/v1" },
    model: "Qwen/Qwen3-32B-TEE",
    temperature: 0.2,
  })
}

function extractInputs(messages) {
  const userText = messages
    .filter(message => message.role === "user")
    .map(message => message.content)
    .join("\n\n")

  const jdMatch = userText.match(/(?:job description|jd)\s*:\s*([\s\S]*?)(?=(?:\n\s*(?:resume|candidate)\s*\d*\s*:)|$)/i)
  const jobDescription = (jdMatch?.[1] ?? userText).trim()

  const resumeMatches = [...userText.matchAll(/(?:resume|candidate)\s*\d*\s*:\s*([\s\S]*?)(?=\n\s*(?:resume|candidate)\s*\d*\s*:|$)/gi)]
  const resumeTexts = resumeMatches.map(match => match[1].trim()).filter(Boolean)

  return { jobDescription, resumeTexts }
}

function hashEmbedding(text) {
  const vector = new Array(VECTOR_SIZE).fill(0)
  const tokens = text.toLowerCase().match(/[a-z0-9+#.-]+/g) ?? []

  for (const token of tokens) {
    let hash = 2166136261
    for (let i = 0; i < token.length; i += 1) {
      hash ^= token.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    vector[Math.abs(hash) % VECTOR_SIZE] += 1
  }

  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1
  return vector.map(value => value / norm)
}

function cosineSimilarity(left, right) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0)
}

function asJson(text, fallback) {
  const cleaned = text.replace(/```json|```/g, "").trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    return fallback
  }
}

async function runJsonChain(model, template, values, fallback) {
  const chain = PromptTemplate.fromTemplate(template).pipe(model).pipe(new JsonOutputParser())
  try {
    return await chain.invoke(values)
  } catch {
    const textChain = PromptTemplate.fromTemplate(template).pipe(model).pipe(new StringOutputParser())
    return asJson(await textChain.invoke(values), fallback)
  }
}

async function jdAnalystAgent(state) {
  const model = createModel()
  const requirementProfile = await runJsonChain(
    model,
    `You are the JD Analyst Agent.
Extract a weighted recruitment Requirement_Profile from this job description.
Return strict JSON only with keys: role, hard_skills, soft_skills, years_experience, education, industry_keywords, weights.
Weights must total 1 across hard_skills, soft_skills, experience, education, semantic_fit.

Job description:
{jobDescription}`,
    { jobDescription: state.jobDescription },
    {
      role: "Unknown role",
      hard_skills: [],
      soft_skills: [],
      years_experience: null,
      education: null,
      industry_keywords: [],
      weights: { hard_skills: 0.35, soft_skills: 0.15, experience: 0.2, education: 0.1, semantic_fit: 0.2 },
    },
  )

  return { requirementProfile }
}

async function resumeIngestorAgent(state) {
  const model = createModel()
  const resumeTexts = state.resumeTexts.length > 0 ? state.resumeTexts : [state.messages.map(message => message.content).join("\n\n")]
  const candidates = []

  for (let index = 0; index < resumeTexts.length; index += 1) {
    const candidate = await runJsonChain(
      model,
      `You are the Resume Ingestor Agent.
Normalize this resume into a Skill_Matrix aligned to the requirement profile.
Return strict JSON only with keys: name, years_experience, education, hard_skills, soft_skills, project_summaries, seniority_level, raw_summary.

Requirement profile:
{requirementProfile}

Resume:
{resume}`,
      {
        requirementProfile: JSON.stringify(state.requirementProfile),
        resume: resumeTexts[index],
      },
      {
        name: `Candidate ${index + 1}`,
        years_experience: null,
        education: null,
        hard_skills: [],
        soft_skills: [],
        project_summaries: [],
        seniority_level: "Unknown",
        raw_summary: resumeTexts[index].slice(0, 800),
      },
    )
    candidates.push({ id: `candidate-${index + 1}`, ...candidate })
  }

  return { candidates }
}

async function storeAndScoreWithChroma(jobDescription, requirementProfile, candidates) {
  const jdEmbedding = hashEmbedding(`${jobDescription}\n${JSON.stringify(requirementProfile)}`)
  const candidateEmbeddings = candidates.map(candidate => hashEmbedding(JSON.stringify(candidate)))
  let vectorStoreStatus = "chroma_unavailable"
  let semanticScores = candidateEmbeddings.map(embedding => cosineSimilarity(jdEmbedding, embedding))

  try {
    const client = new ChromaClient({ path: process.env.CHROMA_URL ?? "http://localhost:8000" })
    const collection = await client.getOrCreateCollection({ name: COLLECTION_NAME })
    await collection.upsert({
      ids: candidates.map(candidate => candidate.id),
      documents: candidates.map(candidate => JSON.stringify(candidate)),
      metadatas: candidates.map(candidate => ({ name: candidate.name ?? candidate.id })),
      embeddings: candidateEmbeddings,
    })

    const result = await collection.query({
      queryEmbeddings: [jdEmbedding],
      nResults: candidates.length,
    })

    const distances = result.distances?.[0] ?? []
    const ids = result.ids?.[0] ?? []
    const byId = new Map(ids.map((id, index) => [id, Math.max(0, 1 - (distances[index] ?? 1))]))
    semanticScores = candidates.map(candidate => byId.get(candidate.id) ?? 0)
    vectorStoreStatus = `chroma:${process.env.CHROMA_URL ?? "http://localhost:8000"}`
  } catch (error) {
    vectorStoreStatus = `chroma_unavailable:${error.message}`
  }

  return { semanticScores, vectorStoreStatus }
}

function scoreCandidate(requirementProfile, candidate, semanticScore) {
  const requiredHardSkills = requirementProfile.hard_skills ?? []
  const requiredSoftSkills = requirementProfile.soft_skills ?? []
  const candidateHardSkills = new Set((candidate.hard_skills ?? []).map(skill => String(skill).toLowerCase()))
  const candidateSoftSkills = new Set((candidate.soft_skills ?? []).map(skill => String(skill).toLowerCase()))
  const weights = requirementProfile.weights ?? {}

  const hardSkillScore = requiredHardSkills.length
    ? requiredHardSkills.filter(skill => candidateHardSkills.has(String(skill).toLowerCase())).length / requiredHardSkills.length
    : 0.5
  const softSkillScore = requiredSoftSkills.length
    ? requiredSoftSkills.filter(skill => candidateSoftSkills.has(String(skill).toLowerCase())).length / requiredSoftSkills.length
    : 0.5
  const experienceScore = requirementProfile.years_experience
    ? Math.min(1, Number(candidate.years_experience ?? 0) / Number(requirementProfile.years_experience))
    : 0.6
  const educationScore = requirementProfile.education && candidate.education
    ? Number(String(candidate.education).toLowerCase().includes(String(requirementProfile.education).toLowerCase()))
    : 0.6

  const finalScore =
    (weights.hard_skills ?? 0.35) * hardSkillScore +
    (weights.soft_skills ?? 0.15) * softSkillScore +
    (weights.experience ?? 0.2) * experienceScore +
    (weights.education ?? 0.1) * educationScore +
    (weights.semantic_fit ?? 0.2) * semanticScore

  return {
    hardSkillScore,
    softSkillScore,
    experienceScore,
    educationScore,
    semanticScore,
    finalScore: Math.round(finalScore * 100),
  }
}

async function matcherScorerAgent(state) {
  const { semanticScores, vectorStoreStatus } = await storeAndScoreWithChroma(
    state.jobDescription,
    state.requirementProfile,
    state.candidates,
  )

  const leaderboard = state.candidates
    .map((candidate, index) => ({
      ...candidate,
      scoring_breakdown: scoreCandidate(state.requirementProfile, candidate, semanticScores[index] ?? 0),
    }))
    .sort((left, right) => right.scoring_breakdown.finalScore - left.scoring_breakdown.finalScore)
    .map((candidate, index) => ({ rank: index + 1, ...candidate }))

  return { leaderboard, vectorStoreStatus }
}

async function interviewerStrategyAgent(state) {
  const model = createModel()
  const interviewerGuides = await runJsonChain(
    model,
    `You are the Interviewer Strategy Agent.
For each candidate, identify likely skill gaps and produce tailored technical and behavioral interview questions.
Return strict JSON only as an array. Each item must contain candidate_name, gaps, technical_questions, behavioral_questions.

Requirement profile:
{requirementProfile}

Leaderboard:
{leaderboard}`,
    {
      requirementProfile: JSON.stringify(state.requirementProfile),
      leaderboard: JSON.stringify(state.leaderboard),
    },
    state.leaderboard.map(candidate => ({
      candidate_name: candidate.name,
      gaps: [],
      technical_questions: [],
      behavioral_questions: [],
    })),
  )

  return { interviewerGuides }
}

async function reporterAgent(state) {
  const model = createModel()
  const report = await PromptTemplate.fromTemplate(
    `You are the Reporter Agent.
Create an executive-ready hiring manager report. Include:
- Requirement profile summary
- Ranked candidate leaderboard with score breakdowns
- Top recommendation
- Interviewer guide for the top candidates
- A note that candidate semantic search used ChromaDB, with this status: {vectorStoreStatus}

Requirement profile:
{requirementProfile}

Leaderboard:
{leaderboard}

Interviewer guides:
{interviewerGuides}`,
  )
    .pipe(model)
    .pipe(new StringOutputParser())
    .invoke({
      requirementProfile: JSON.stringify(state.requirementProfile),
      leaderboard: JSON.stringify(state.leaderboard),
      interviewerGuides: JSON.stringify(state.interviewerGuides),
      vectorStoreStatus: state.vectorStoreStatus,
    })

  return { report }
}

const graph = new StateGraph(WorkflowState)
  .addNode("jdAnalyst", jdAnalystAgent)
  .addNode("resumeIngestor", resumeIngestorAgent)
  .addNode("matcherScorer", matcherScorerAgent)
  .addNode("interviewerStrategy", interviewerStrategyAgent)
  .addNode("reporter", reporterAgent)
  .addEdge(START, "jdAnalyst")
  .addEdge("jdAnalyst", "resumeIngestor")
  .addEdge("resumeIngestor", "matcherScorer")
  .addEdge("matcherScorer", "interviewerStrategy")
  .addEdge("interviewerStrategy", "reporter")
  .addEdge("reporter", END)
  .compile()

export async function runRecruitingWorkflowDataFromMessages(messages) {
  const { jobDescription, resumeTexts } = extractInputs(messages)

  if (!jobDescription) {
    throw new Error("Please share the job description first so I can build the requirement profile.")
  }

  if (resumeTexts.length === 0) {
    throw new Error("I found the job description, but I still need candidate resumes. Paste each one as `Resume: ...` or `Candidate: ...` so I can ingest and score them.")
  }

  return graph.invoke({ messages, jobDescription, resumeTexts })
}

export async function runRecruitingWorkflowData(jobDescription, resumeTexts) {
  if (!jobDescription?.trim()) {
    throw new Error("Job description is required.")
  }

  const cleanResumeTexts = resumeTexts.map(text => text.trim()).filter(Boolean)
  if (cleanResumeTexts.length === 0) {
    throw new Error("At least one resume is required.")
  }

  return graph.invoke({
    messages: [
      { role: "user", content: `Job Description:\n${jobDescription}` },
      ...cleanResumeTexts.map((resume, index) => ({
        role: "user",
        content: `Resume ${index + 1}:\n${resume}`,
      })),
    ],
    jobDescription: jobDescription.trim(),
    resumeTexts: cleanResumeTexts,
  })
}

export async function runRecruitingWorkflow(messages) {
  try {
    const result = await runRecruitingWorkflowDataFromMessages(messages)
    return result.report
  } catch (error) {
    return error.message
  }
}

export function serializeWorkflowResult(result) {
  return {
    requirement_profile: result.requirementProfile,
    candidates: result.candidates,
    leaderboard: result.leaderboard,
    interviewer_guides: result.interviewerGuides,
    report: result.report,
    vector_store_status: result.vectorStoreStatus,
  }
}
