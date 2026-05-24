import { Annotation, END, START, StateGraph } from "@langchain/langgraph"
import { JsonOutputParser, StringOutputParser } from "@langchain/core/output_parsers"
import { PromptTemplate } from "@langchain/core/prompts"
import { ChatOpenAI } from "@langchain/openai"
import { ChromaClient } from "chromadb"

const VECTOR_SIZE = 384
const COLLECTION_NAME = "candidate_profiles"

// ============================================================================
// Keyword tables (mirroring Python backend)
// ============================================================================
const HARD_SKILL_KEYWORDS = [
  "python", "sql", "javascript", "typescript", "java", "c++", "c#", "go", "rust",
  "react", "vue", "angular", "svelte", "next.js", "node.js", "express", "fastapi",
  "django", "flask", "spring boot", "rails", "html", "css", "tailwind", "graphql",
  "rest", "websocket", "aws", "azure", "gcp", "docker", "kubernetes", "terraform",
  "jenkins", "github actions", "ansible", "linux", "nginx", "postgresql", "mysql",
  "mongodb", "redis", "elasticsearch", "neo4j", "dynamodb", "sqlite", "supabase",
  "spark", "pandas", "numpy", "pytorch", "tensorflow", "scikit-learn", "hugging face",
  "nlp", "computer vision", "opencv", "spacy", "langchain", "llm", "rag",
  "machine learning", "data engineering", "system design", "distributed systems",
  "microservices", "api", "etl", "ci/cd", "git", "rabbitmq", "kafka", "celery",
  "gunicorn",
]

const SOFT_SKILL_KEYWORDS = [
  "communication", "leadership", "collaboration", "teamwork", "stakeholder management",
  "mentoring", "problem solving", "ownership", "adaptability", "cross-functional",
  "presentation", "analytical thinking", "critical thinking", "decision making",
  "time management", "negotiation", "conflict resolution", "empathy", "creativity",
  "innovation", "accountability", "delegation",
]

const KEYWORD_ALIASES = {
  communication: ["communicated", "communicates", "presentation", "stakeholder", "stakeholders", "written"],
  leadership: ["led", "lead", "leading", "managed", "manager", "mentored", "owned", "ownership"],
  collaboration: ["collaborated", "cross-functional", "cross functional", "partnered"],
  teamwork: ["team", "teams", "teammates"],
  "problem solving": ["troubleshot", "debugged", "resolved", "diagnosed"],
  mentoring: ["mentored", "coached", "trained"],
  "stakeholder management": ["stakeholders", "stakeholder alignment", "business partners"],
  "analytical thinking": ["analysis", "analytics", "analytical"],
  langchain: ["langchain", "lang chain"],
  "machine learning": ["ml", "models", "modeling", "deep learning", "neural network"],
  "data engineering": ["pipelines", "data pipeline", "etl"],
  "system design": ["architecture", "architected", "designed", "designing"],
  "ci/cd": ["continuous integration", "continuous deployment", "ci cd"],
  microservices: ["micro service", "micro-services", "microservice"],
  "critical thinking": ["critical", "evaluate", "evaluating"],
  "decision making": ["decisions", "decision", "deciding"],
  git: ["github", "gitlab", "version control"],
  rest: ["restful", "rest api", "restful api"],
  javascript: ["js", "es6", "es2015", "ecmascript"],
  typescript: ["ts"],
  python: ["py"],
  postgresql: ["postgres", "psql"],
  kubernetes: ["k8s", "k8"],
  tensorflow: ["tf"],
}

const ZH_KEYWORD_MAP = {
  python: ["python"], java: ["java"], javascript: ["javascript"], typescript: ["typescript"],
  "机器学习": ["machine learning"], "深度学习": ["deep learning"], "自然语言处理": ["nlp"],
  "计算机视觉": ["computer vision"], "数据库": ["sql"], "云计算": ["cloud"],
  docker: ["docker"], kubernetes: ["kubernetes"], "微服务": ["microservices"],
  "前端": ["html", "css", "javascript"], "后端": ["python", "java", "node.js"],
  "全栈": ["javascript", "python"], "人工智能": ["ai"], "大语言模型": ["llm"],
  "向量数据库": ["mongodb", "elasticsearch"], "分布式": ["distributed systems", "microservices"],
  devops: ["ci/cd", "docker", "kubernetes"], "项目管理": ["stakeholder management"],
  "团队协作": ["teamwork", "collaboration"], "沟通": ["communication"], "领导力": ["leadership"],
  "spring boot": ["spring boot"], linux: ["linux"], aws: ["aws"], azure: ["azure"],
  react: ["react"], vue: ["vue"], angular: ["angular"], spark: ["spark"],
  pandas: ["pandas"], pytorch: ["pytorch"], tensorflow: ["tensorflow"],
}

// --- Skill adjacency ---
const SKILL_ADJACENCY = {
  react: ["vue", "angular", "svelte", "next.js"],
  vue: ["react", "angular", "svelte"],
  angular: ["react", "vue", "svelte"],
  svelte: ["react", "vue", "angular"],
  "next.js": ["react", "vue"],
  "node.js": ["express", "fastapi", "django", "flask"],
  python: ["java", "go", "rust", "c++"],
  java: ["python", "c#", "go"],
  javascript: ["typescript", "python"],
  typescript: ["javascript", "python"],
  postgresql: ["mysql", "sqlite", "mongodb", "supabase"],
  mysql: ["postgresql", "sqlite", "mongodb"],
  mongodb: ["postgresql", "mysql", "dynamodb", "redis"],
  aws: ["azure", "gcp"],
  azure: ["aws", "gcp"],
  gcp: ["aws", "azure"],
  docker: ["kubernetes"],
  kubernetes: ["docker"],
  pytorch: ["tensorflow", "scikit-learn"],
  tensorflow: ["pytorch", "scikit-learn"],
  "scikit-learn": ["pytorch", "tensorflow", "pandas"],
  pandas: ["numpy", "spark"],
  numpy: ["pandas", "spark"],
  fastapi: ["django", "flask", "express"],
  django: ["fastapi", "flask", "spring boot"],
  flask: ["fastapi", "django", "express"],
  "spring boot": ["django", "flask"],
  graphql: ["rest"],
  rest: ["graphql"],
}

const SOFT_SKILL_ADJACENCY = {
  leadership: ["management", "mentoring", "delegation", "ownership", "accountability"],
  communication: ["presentation", "stakeholder management", "negotiation", "collaboration"],
  collaboration: ["teamwork", "cross-functional", "communication", "stakeholder management"],
  teamwork: ["collaboration", "cross-functional", "communication"],
  "problem solving": ["analytical thinking", "critical thinking", "decision making"],
  "analytical thinking": ["problem solving", "critical thinking", "data engineering"],
  "critical thinking": ["problem solving", "analytical thinking", "decision making"],
  "decision making": ["critical thinking", "problem solving", "ownership"],
  presentation: ["communication", "stakeholder management"],
  negotiation: ["communication", "stakeholder management", "conflict resolution"],
  mentoring: ["leadership", "coaching", "communication"],
  delegation: ["leadership", "management", "teamwork"],
  creativity: ["innovation", "problem solving"],
  innovation: ["creativity", "problem solving", "ownership"],
}

const ADJACENCY_CREDIT = 0.30

// --- Negation patterns ---
const NEGATION_PATTERNS = [
  /(?:no|not|don'?t|doesn'?t|isn'?t|aren'?t|haven'?t|hasn'?t|without|lack(?:s|ing|ed)?|zero|none|no\s*experience|not\s*familiar|没有|无|不会|不了解|不具备)\b/i,
]

// --- Seniority signals ---
const SENIORITY_SIGNALS = [
  { pattern: /\b(?:cto|chief\s+technology|chief\s+technical)\b/i, weight: 0.12 },
  { pattern: /\b(?:vp|vice\s+president|director|head\s+of)\b/i, weight: 0.10 },
  { pattern: /\b(?:principal|staff|fellow)\b/i, weight: 0.08 },
  { pattern: /\b(?:senior|sr\.?|lead\s+(?:developer|engineer|architect))\b/i, weight: 0.06 },
  { pattern: /\b(?:architect|tech\s+lead)\b/i, weight: 0.05 },
  { pattern: /\b(?:managed|managed\s+a?\s*team|led\s+a?\s*team|team\s+lead)\b/i, weight: 0.04 },
  { pattern: /\b(?:mentored|coached|trained|supervised)\b/i, weight: 0.03 },
]
const SENIORITY_MAX_BONUS = 0.15

// --- Education ---
const EDUCATION_FIELD_KEYWORDS = {
  tech: ["computer science", "computer engineering", "software engineering", "information technology",
         "information systems", "data science", "artificial intelligence", "cybersecurity",
         "electrical engineering", "mathematics", "statistics", "physics"],
  management: ["business administration", "mba", "management", "finance", "economics", "accounting"],
  design: ["design", "graphic design", "ux", "hci", "human-computer"],
}

const EDUCATION_ACHIEVEMENTS = [
  { pattern: /\b(?:summa\s+cum\s+laude|first\s+class\s+honours?)\b/i, weight: 0.08 },
  { pattern: /\b(?:magna\s+cum\s+laude)\b/i, weight: 0.06 },
  { pattern: /\b(?:cum\s+laude|dean'?s?\s+list|with\s+honou?rs?)\b/i, weight: 0.04 },
  { pattern: /\bgpa\s*:?\s*[3-4]\.\d+\b/i, weight: 0.04 },
  { pattern: /\b(?:scholarship|fellowship|distinction)\b/i, weight: 0.05 },
]
const EDUCATION_ACHIEVEMENT_MAX = 0.10

// --- JD emphasis patterns ---
const JD_EMPHASIS_PATTERNS = [
  { pattern: /(?:must\s+have|required|essential|mandatory|strong)\b/i, delta: 0.15 },
  { pattern: /(?:expert|advanced|proficient|deep)\s+(?:knowledge|experience|understanding)/i, delta: 0.10 },
  { pattern: /(?:familiar|basic|working\s+knowledge)/i, delta: -0.10 },
  { pattern: /(?:nice\s+to\s+have|preferred|bonus|plus|ideal)\b/i, delta: -0.15 },
]

// ============================================================================
// Helper functions
// ============================================================================

function normalizeSkill(skill) {
  const lower = skill.toLowerCase()
  for (const [main, aliases] of Object.entries(KEYWORD_ALIASES)) {
    if (main === lower || aliases.includes(lower)) return main
  }
  return lower
}

function containsTerm(text, term) {
  const pattern = new RegExp(`(?<![a-z0-9+#])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9+#])`, "i")
  return pattern.test(text)
}

function isNegated(text, keyword) {
  const lowered = text.toLowerCase()
  const kwLower = keyword.toLowerCase()
  let start = 0
  const occurrences = []
  while (true) {
    const idx = lowered.indexOf(kwLower, start)
    if (idx < 0) break
    occurrences.push(idx)
    start = idx + kwLower.length
  }

  if (occurrences.length === 0) return false

  for (const idx of occurrences) {
    const windowStart = Math.max(0, idx - 20)
    const prefix = lowered.slice(windowStart, idx)
    const negatedHere = NEGATION_PATTERNS.some(p => p.test(prefix))
    if (!negatedHere) return false
  }

  return true
}

function findKeywords(text, keywords) {
  const lowered = text.toLowerCase()
  const found = new Set()

  // Chinese keyword bridging
  for (const [zhTerm, enTerms] of Object.entries(ZH_KEYWORD_MAP)) {
    if (lowered.includes(zhTerm.toLowerCase())) {
      for (const en of enTerms) found.add(normalizeSkill(en))
    }
  }

  // English keyword matching
  for (const keyword of keywords) {
    const normalized = keyword.toLowerCase()
    const terms = [normalized, ...(KEYWORD_ALIASES[normalized] || [])]
    if (terms.some(term => containsTerm(lowered, term))) {
      if (isNegated(text, keyword)) continue
      found.add(normalizeSkill(keyword))
    }
  }

  return Array.from(found)
}

function extractYears(text) {
  const zhNums = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "两": 2 }
  // Chinese patterns
  const zhMatch = text.match(/(\d+)\s*年(?:以上|左右|以内)?(?:的?经验)?/)
  if (zhMatch) return parseFloat(zhMatch[1])
  const zhWordMatch = text.match(/([一二三四五六七八九十两]+)\s*年(?:以上)?(?:的?经验)?/)
  if (zhWordMatch && zhNums[zhWordMatch[1]]) return zhNums[zhWordMatch[1]]

  // Range patterns: take upper bound
  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*[-~到至]\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs|年)/i)
  if (rangeMatch) return parseFloat(rangeMatch[2])

  // Standard patterns
  const patterns = [
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)\s+(?:of\s+)?experience/i,
    /experience\s*(?:of|:)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)/i,
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)/i,
  ]
  let years = []
  for (const pattern of patterns) {
    const matches = text.matchAll(pattern)
    for (const m of matches) years.push(parseFloat(m[1]))
  }
  return years.length > 0 ? Math.max(...years) : null
}

function extractEducation(text) {
  const patterns = [
    { pattern: /ph\.?d|doctorate|博士学位?/i, label: "PhD" },
    { pattern: /master'?s?\s+degree|mba|硕士学位?/i, label: "Master's degree" },
    { pattern: /bachelor'?s?\s+degree|学士学位?/i, label: "Bachelor's degree" },
    { pattern: /diploma|associate'?s?\s+degree|大专|专科|文凭/i, label: "Diploma" },
  ]
  for (const { pattern, label } of patterns) {
    if (pattern.test(text)) return label
  }
  return null
}

function skillProficiency(skill, resumeText) {
  const lowered = resumeText.toLowerCase()
  const skillLower = skill.toLowerCase()

  const strongPatterns = [
    new RegExp(`\\b${skillLower}\\s+(?:expert|advanced|proficient|specialist|master|deep)\\b`, "i"),
    new RegExp(`\\b(?:expert|advanced|proficient|specialist|master)\\s+(?:in\\s+)?${skillLower}\\b`, "i"),
    new RegExp(`\\b${skillLower}\\s+(?:architect|lead|principal)\\b`, "i"),
    new RegExp(`\\b(?:architect|lead|principal)\\s+(?:of\\s+)?${skillLower}\\b`, "i"),
  ]
  if (strongPatterns.some(p => p.test(lowered))) return 1.0

  const aliasList = KEYWORD_ALIASES[skillLower] || []
  const allTerms = [skillLower, ...aliasList]
  let count = 0
  for (const term of allTerms) {
    const matches = lowered.match(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"))
    if (matches) count += matches.length
  }

  if (count >= 3) return 1.0
  if (count === 2) return 0.95
  if (count === 1) return 0.9

  // Alias-only mention
  for (const alias of aliasList) {
    if (containsTerm(lowered, alias)) return 0.85
  }
  return 0.8
}

function assignSkillWeights(jobDescription, hardSkills, softSkills) {
  const jdLower = jobDescription.toLowerCase()

  function position(skill) {
    const idx = jdLower.indexOf(skill.toLowerCase())
    return idx >= 0 ? idx : jdLower.length
  }

  function emphasisBoost(skill) {
    const idx = jdLower.indexOf(skill.toLowerCase())
    if (idx < 0) return 0.0
    const start = Math.max(0, idx - 100)
    const end = Math.min(jdLower.length, idx + skill.length + 100)
    const context = jdLower.slice(start, end)
    let boost = 0.0
    for (const { pattern, delta } of JD_EMPHASIS_PATTERNS) {
      if (pattern.test(context)) boost += delta
    }
    return boost
  }

  const skillWeights = {}

  const sortedHard = [...hardSkills].sort((a, b) => position(a) - position(b))
  for (let i = 0; i < sortedHard.length; i++) {
    let weight = Math.max(0.6, 1.0 - i * 0.05)
    weight += emphasisBoost(sortedHard[i])
    skillWeights[sortedHard[i]] = Math.max(0.1, Math.min(1.0, Math.round(weight * 100) / 100))
  }

  const sortedSoft = [...softSkills].sort((a, b) => position(a) - position(b))
  for (let i = 0; i < sortedSoft.length; i++) {
    let weight = Math.max(0.3, 0.6 - i * 0.05)
    weight += emphasisBoost(sortedSoft[i])
    skillWeights[sortedSoft[i]] = Math.max(0.1, Math.min(1.0, Math.round(weight * 100) / 100))
  }

  return skillWeights
}

// ============================================================================
// Experience & Education scoring (matching Python)
// ============================================================================

function calcExperienceScore(candidateYears, requiredYears, resumeText) {
  if (candidateYears === null || candidateYears === undefined) return 0.2
  if (requiredYears <= 0) {
    // JD did not specify years — differentiate by candidate years alone
    return calcExperienceScoreFallback(candidateYears, resumeText)
  }

  const ratio = candidateYears / requiredYears
  const base = Math.log(1.0 + ratio) / Math.log(3.0)
  let score = Math.min(1.0, Math.max(0.0, base))

  // Seniority signal bonus
  let seniorityBonus = 0.0
  const lowered = (resumeText || "").toLowerCase()
  for (const { pattern, weight } of SENIORITY_SIGNALS) {
    if (pattern.test(lowered)) seniorityBonus += weight
  }
  seniorityBonus = Math.min(seniorityBonus, SENIORITY_MAX_BONUS)

  return Math.min(1.0, score + seniorityBonus)
}

function calcExperienceScoreFallback(candidateYears, resumeText) {
  if (candidateYears === null || candidateYears === undefined) return 0.3
  let base = 0.3 + Math.min(0.5, candidateYears / 12.0)

  let seniorityBonus = 0.0
  const lowered = (resumeText || "").toLowerCase()
  for (const { pattern, weight } of SENIORITY_SIGNALS) {
    if (pattern.test(lowered)) seniorityBonus += weight
  }
  seniorityBonus = Math.min(seniorityBonus, SENIORITY_MAX_BONUS)

  return Math.min(1.0, base + seniorityBonus)
}

function calcEducationScore(required, candidate, resumeText) {
  if (!required) return calcEducationScoreFallback(candidate, resumeText)
  if (!candidate) return 0.0

  const order = { "Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4 }
  const reqLevel = order[required] || 0
  const candLevel = order[candidate] || 0
  if (reqLevel === 0 || candLevel === 0) return 0.5

  const levelGap = candLevel - reqLevel
  let base
  if (levelGap >= 2) base = 1.0
  else if (levelGap === 1) base = 0.95
  else if (levelGap === 0) base = 0.85
  else if (levelGap === -1) base = 0.55
  else base = Math.max(0.0, 0.3 + levelGap * 0.25)

  // Field relevance
  const lowered = (resumeText || "").toLowerCase()
  let fieldBonus = 0.0
  for (const fieldKeywords of Object.values(EDUCATION_FIELD_KEYWORDS)) {
    for (const kw of fieldKeywords) {
      if (lowered.includes(kw)) { fieldBonus = 0.08; break }
    }
    if (fieldBonus > 0) break
  }

  // Achievement bonus
  let achievementBonus = 0.0
  for (const { pattern, weight } of EDUCATION_ACHIEVEMENTS) {
    if (pattern.test(lowered)) achievementBonus += weight
  }
  achievementBonus = Math.min(achievementBonus, EDUCATION_ACHIEVEMENT_MAX)

  const overqualBonus = levelGap >= 2 ? 0.05 : 0.0

  return Math.min(1.0, base + fieldBonus + achievementBonus + overqualBonus)
}

function calcEducationScoreFallback(candidate, resumeText) {
  if (!candidate) return 0.3

  const order = { "Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4 }
  const candLevel = order[candidate] || 0
  if (candLevel === 0) return 0.4

  const baseMap = { 1: 0.45, 2: 0.60, 3: 0.75, 4: 0.90 }
  let base = baseMap[candLevel] || 0.5

  const lowered = (resumeText || "").toLowerCase()
  let fieldBonus = 0.0
  for (const fieldKeywords of Object.values(EDUCATION_FIELD_KEYWORDS)) {
    for (const kw of fieldKeywords) {
      if (lowered.includes(kw)) { fieldBonus = 0.08; break }
    }
    if (fieldBonus > 0) break
  }

  let achievementBonus = 0.0
  for (const { pattern, weight } of EDUCATION_ACHIEVEMENTS) {
    if (pattern.test(lowered)) achievementBonus += weight
  }
  achievementBonus = Math.min(achievementBonus, EDUCATION_ACHIEVEMENT_MAX)

  return Math.min(1.0, base + fieldBonus + achievementBonus)
}

// ============================================================================
// LangGraph state
// ============================================================================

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

// ============================================================================
// JD Analyst Agent
// ============================================================================

async function jdAnalystAgent(state) {
  const model = createModel()

  // First, use deterministic keyword extraction to get initial skills
  const extractedHard = findKeywords(state.jobDescription, HARD_SKILL_KEYWORDS)
  const extractedSoft = findKeywords(state.jobDescription, SOFT_SKILL_KEYWORDS)
  const extractedYears = extractYears(state.jobDescription)
  const extractedEdu = extractEducation(state.jobDescription)

  // Then use LLM for refinement and additional context
  const llmProfile = await runJsonChain(
    model,
    `You are the JD Analyst Agent.
Extract a weighted recruitment Requirement_Profile from this job description.
Return strict JSON only with keys: role, hard_skills, soft_skills, years_experience, education, industry_keywords, weights.
Weights must total 1 across hard_skills, soft_skills, experience, education, semantic_fit.
Use these pre-extracted skills as the base, and add any missing ones you detect:
Hard skills detected: {extractedHard}
Soft skills detected: {extractedSoft}
Years detected: {extractedYears}
Education detected: {extractedEdu}

Job description:
{jobDescription}`,
    {
      jobDescription: state.jobDescription,
      extractedHard: JSON.stringify(extractedHard),
      extractedSoft: JSON.stringify(extractedSoft),
      extractedYears: extractedYears ?? "null",
      extractedEdu: extractedEdu ?? "null",
    },
    {
      role: "Unknown role",
      hard_skills: extractedHard,
      soft_skills: extractedSoft,
      years_experience: extractedYears,
      education: extractedEdu,
      industry_keywords: [],
      weights: { hard_skills: 0.35, soft_skills: 0.15, experience: 0.2, education: 0.1, semantic_fit: 0.2 },
    },
  )

  // Merge LLM output with deterministic extraction (deterministic wins for reliability)
  const hardSkills = [...new Set([...(llmProfile.hard_skills || []), ...extractedHard])]
  const softSkills = [...new Set([...(llmProfile.soft_skills || []), ...extractedSoft])]

  const skillWeights = assignSkillWeights(state.jobDescription, hardSkills, softSkills)

  const requirementProfile = {
    role: llmProfile.role || "Unknown role",
    hard_skills: hardSkills,
    soft_skills: softSkills,
    years_experience: llmProfile.years_experience ?? extractedYears,
    education: llmProfile.education ?? extractedEdu,
    industry_keywords: llmProfile.industry_keywords || [],
    skill_weights: skillWeights,
    weights: llmProfile.weights || { hard_skills: 0.35, soft_skills: 0.15, experience: 0.2, education: 0.1, semantic_fit: 0.2 },
  }

  return { requirementProfile }
}

// ============================================================================
// Resume Ingestor Agent
// ============================================================================

async function resumeIngestorAgent(state) {
  const model = createModel()
  const resumeTexts = state.resumeTexts.length > 0 ? state.resumeTexts : [state.messages.map(message => message.content).join("\n\n")]
  const candidates = []

  for (let index = 0; index < resumeTexts.length; index += 1) {
    const resumeText = resumeTexts[index]

    // Deterministic extraction as reliable base
    const detHard = findKeywords(resumeText, [...HARD_SKILL_KEYWORDS, ...(state.requirementProfile.hard_skills || [])])
    const detSoft = findKeywords(resumeText, [...SOFT_SKILL_KEYWORDS, ...(state.requirementProfile.soft_skills || [])])
    const detYears = extractYears(resumeText)
    const detEdu = extractEducation(resumeText)

    // LLM extraction for refinement
    const llmCandidate = await runJsonChain(
      model,
      `You are the Resume Ingestor Agent.
Normalize this resume into a Skill_Matrix aligned to the requirement profile.
Return strict JSON only with keys: name, years_experience, education, hard_skills, soft_skills, project_summaries, seniority_level, raw_summary.
Use these pre-extracted values as the base:
Hard skills detected: {extractedHard}
Soft skills detected: {extractedSoft}
Years detected: {extractedYears}
Education detected: {extractedEdu}

Requirement profile:
{requirementProfile}

Resume:
{resume}`,
      {
        requirementProfile: JSON.stringify(state.requirementProfile),
        resume: resumeText,
        extractedHard: JSON.stringify(detHard),
        extractedSoft: JSON.stringify(detSoft),
        extractedYears: detYears ?? "null",
        extractedEdu: detEdu ?? "null",
      },
      {
        name: `Candidate ${index + 1}`,
        years_experience: detYears,
        education: detEdu,
        hard_skills: detHard,
        soft_skills: detSoft,
        project_summaries: [],
        seniority_level: "Unknown",
        raw_summary: resumeText.slice(0, 800),
      },
    )

    // Merge: deterministic + LLM, dedupe
    const candidateHard = [...new Set([...(llmCandidate.hard_skills || []), ...detHard])]
    const candidateSoft = [...new Set([...(llmCandidate.soft_skills || []), ...detSoft])]

    candidates.push({
      id: `candidate-${index + 1}`,
      name: llmCandidate.name || `Candidate ${index + 1}`,
      years_experience: llmCandidate.years_experience ?? detYears,
      education: llmCandidate.education ?? detEdu,
      hard_skills: candidateHard,
      soft_skills: candidateSoft,
      project_summaries: llmCandidate.project_summaries || [],
      seniority_level: llmCandidate.seniority_level || "Unknown",
      raw_summary: (llmCandidate.raw_summary || resumeText).slice(0, 800),
    })
  }

  return { candidates }
}

// ============================================================================
// Semantic similarity with TF-IDF fallback (no FNV hash)
// ============================================================================

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9+#]+/g) || [])
}

function cosineFromCounts(left, right) {
  const allKeys = new Set([...Object.keys(left), ...Object.keys(right)])
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (const key of allKeys) {
    const lv = left[key] || 0
    const rv = right[key] || 0
    dot += lv * rv
    leftNorm += lv * lv
    rightNorm += rv * rv
  }
  const denom = Math.sqrt(leftNorm) * Math.sqrt(rightNorm)
  return denom > 0 ? dot / denom : 0
}

async function storeAndScoreWithChroma(jobDescription, requirementProfile, candidates) {
  const jdText = `${jobDescription} ${requirementProfile.hard_skills?.join(" ") || ""} ${requirementProfile.soft_skills?.join(" ") || ""}`
  const candidateTexts = candidates.map(candidate =>
    [candidate.raw_summary, ...(candidate.hard_skills || []), ...(candidate.soft_skills || []), ...(candidate.project_summaries || [])]
      .filter(Boolean).join(" "),
  )

  // TF-IDF fallback
  const jdTokens = tokenize(jdText)
  const jdCounter = {}
  for (const t of jdTokens) jdCounter[t] = (jdCounter[t] || 0) + 1

  let semanticScores = candidateTexts.map(text => {
    const cTokens = tokenize(text)
    const cCounter = {}
    for (const t of cTokens) cCounter[t] = (cCounter[t] || 0) + 1
    return cosineFromCounts(jdCounter, cCounter)
  })

  let vectorStoreStatus = "chroma_unavailable:local_tfidf_fallback"

  try {
    const client = new ChromaClient({ path: process.env.CHROMA_URL ?? "http://localhost:8000" })
    const collection = await client.getOrCreateCollection({ name: COLLECTION_NAME })
    await collection.upsert({
      ids: candidates.map(candidate => candidate.id),
      documents: candidateTexts,
      metadatas: candidates.map(candidate => ({ name: candidate.name ?? candidate.id })),
    })

    const result = await collection.query({
      queryTexts: [jdText],
      nResults: candidates.length,
    })

    const distances = result.distances?.[0] ?? []
    const ids = result.ids?.[0] ?? []
    const byId = new Map(ids.map((id, idx) => [id, Math.max(0, 1 - (distances[idx] ?? 1))]))
    semanticScores = candidates.map(candidate => byId.get(candidate.id) ?? 0)
    vectorStoreStatus = `chroma:${process.env.CHROMA_URL ?? "http://localhost:8000"}`
  } catch (error) {
    vectorStoreStatus = `chroma_unavailable:${error.message}; local_tfidf_fallback`
  }

  return { semanticScores, vectorStoreStatus }
}

// ============================================================================
// Score Candidate — weighted scoring matching Python backend
// ============================================================================

function scoreCandidate(requirementProfile, candidate, semanticScore) {
  const requiredHard = new Set((requirementProfile.hard_skills || []).map(s => s.toLowerCase()))
  const requiredSoft = new Set((requirementProfile.soft_skills || []).map(s => s.toLowerCase()))
  const candidateHard = new Set((candidate.hard_skills || []).map(s => s.toLowerCase()))
  const candidateSoft = new Set((candidate.soft_skills || []).map(s => s.toLowerCase()))

  const matchedHard = new Set([...requiredHard].filter(s => candidateHard.has(s)))
  const matchedSoft = new Set([...requiredSoft].filter(s => candidateSoft.has(s)))
  const missingHard = new Set([...requiredHard].filter(s => !candidateHard.has(s)))
  const missingSoft = new Set([...requiredSoft].filter(s => !candidateSoft.has(s)))

  const skillWeights = requirementProfile.skill_weights || {}
  const weightEntries = Object.entries(skillWeights)

  let hardSkillScore = 0.0
  let softSkillScore = 0.0
  let skillScore = 0.0

  if (weightEntries.length > 0) {
    const totalWeight = weightEntries.reduce((sum, [, w]) => sum + w, 0)

    const hardWeightTotal = weightEntries
      .filter(([s]) => requiredHard.has(s.toLowerCase()))
      .reduce((sum, [, w]) => sum + w, 0)
    const softWeightTotal = weightEntries
      .filter(([s]) => requiredSoft.has(s.toLowerCase()))
      .reduce((sum, [, w]) => sum + w, 0)

    // Hard skills: weighted match + proficiency + adjacency
    let hardMatchedWeight = 0.0
    let hardAdjacentWeight = 0.0
    for (const [skill, weight] of weightEntries) {
      const skillLower = skill.toLowerCase()
      if (matchedHard.has(skillLower)) {
        hardMatchedWeight += weight * skillProficiency(skill, candidate.raw_summary || "")
      } else if (missingHard.has(skillLower)) {
        const adjacents = SKILL_ADJACENCY[skillLower] || []
        if (adjacents.some(adj => candidateHard.has(adj.toLowerCase()))) {
          hardAdjacentWeight += weight * ADJACENCY_CREDIT
        }
      }
    }
    hardSkillScore = hardWeightTotal > 0 ? (hardMatchedWeight + hardAdjacentWeight) / hardWeightTotal : Math.min(1.0, candidateHard.size / 6.0)

    // Soft skills: weighted match + proficiency + adjacency
    let softMatchedWeight = 0.0
    let softAdjacentWeight = 0.0
    for (const [skill, weight] of weightEntries) {
      const skillLower = skill.toLowerCase()
      if (matchedSoft.has(skillLower)) {
        softMatchedWeight += weight * skillProficiency(skill, candidate.raw_summary || "")
      } else if (missingSoft.has(skillLower)) {
        const adjacents = SOFT_SKILL_ADJACENCY[skillLower] || []
        if (adjacents.some(adj => candidateSoft.has(adj.toLowerCase()))) {
          softAdjacentWeight += weight * ADJACENCY_CREDIT
        }
      }
    }
    softSkillScore = softWeightTotal > 0 ? (softMatchedWeight + softAdjacentWeight) / softWeightTotal : Math.min(1.0, candidateSoft.size / 4.0)

    // Combined skill score: weighted blend of hard + soft
    skillScore = hardSkillScore * 0.7 + softSkillScore * 0.3
  } else {
    // JD did not specify explicit skills — differentiate by candidate skill richness
    hardSkillScore = requiredHard.size > 0 ? matchedHard.size / requiredHard.size : Math.min(1.0, candidateHard.size / 6.0)
    softSkillScore = requiredSoft.size > 0 ? matchedSoft.size / requiredSoft.size : Math.min(1.0, candidateSoft.size / 4.0)
    skillScore = hardSkillScore * 0.7 + softSkillScore * 0.3
  }

  // Experience score
  const experienceScore = calcExperienceScore(
    candidate.years_experience,
    requirementProfile.years_experience,
    candidate.raw_summary || "",
  )

  // Education score
  const educationScore = calcEducationScore(
    requirementProfile.education,
    candidate.education,
    candidate.raw_summary || "",
  )

  // PRD formula: skill * 70 + experience * 15 + education * 5 + semantic * 10
  const finalScore =
    skillScore * 70.0 +
    experienceScore * 15.0 +
    educationScore * 5.0 +
    semanticScore * 10.0

  // Build evidence
  const matchEvidence = []
  if (matchedHard.size > 0)
    matchEvidence.push(`Matched ${matchedHard.size}/${requiredHard.size} hard skills: ${[...matchedHard].join(", ")}`)
  if (missingHard.size > 0)
    matchEvidence.push(`Missing hard skills: ${[...missingHard].join(", ")}`)
  if (matchedSoft.size > 0)
    matchEvidence.push(`Matched ${matchedSoft.size}/${requiredSoft.size} soft skills: ${[...matchedSoft].join(", ")}`)
  if (requirementProfile.years_experience > 0)
    matchEvidence.push(`Experience: ${candidate.years_experience ?? "?"} yrs vs ${requirementProfile.years_experience} required`)

  return {
    hardSkillScore: Math.round(hardSkillScore * 10000) / 10000,
    softSkillScore: Math.round(softSkillScore * 10000) / 10000,
    experienceScore: Math.round(experienceScore * 10000) / 10000,
    educationScore: Math.round(educationScore * 10000) / 10000,
    semanticScore: Math.round(semanticScore * 10000) / 10000,
    skillScore: Math.round(skillScore * 10000) / 10000,
    finalScore: Math.round(finalScore * 10) / 10,
    hardSkillReason: requiredHard.size > 0
      ? (`Matched ${matchedHard.size}/${requiredHard.size} hard skills` +
        (matchedHard.size ? ` (${[...matchedHard].join(", ")})` : "") +
        (missingHard.size ? `; Missing: ${[...missingHard].join(", ")}` : ""))
      : (`JD did not specify hard skills; candidate has ${candidateHard.size}` +
        (candidateHard.size ? ` (${[...candidateHard].join(", ")})` : "")),
    softSkillReason: requiredSoft.size > 0
      ? (`Matched ${matchedSoft.size}/${requiredSoft.size} soft skills` +
        (matchedSoft.size ? ` (${[...matchedSoft].join(", ")})` : ""))
      : (`JD did not specify soft skills; candidate has ${candidateSoft.size}` +
        (candidateSoft.size ? ` (${[...candidateSoft].join(", ")})` : "")),
    experienceReason: requirementProfile.years_experience > 0
      ? `${candidate.years_experience ?? "?"} yrs vs ${requirementProfile.years_experience} required (score: ${(experienceScore * 100).toFixed(0)}%)`
      : `${candidate.years_experience ?? "?"} yrs (JD did not specify; score: ${(experienceScore * 100).toFixed(0)}%)`,
    educationReason: requirementProfile.education
      ? `Candidate: ${candidate.education ?? "N/A"}, Required: ${requirementProfile.education} (score: ${(educationScore * 100).toFixed(0)}%)`
      : `Candidate: ${candidate.education ?? "N/A"} (JD did not specify; score: ${(educationScore * 100).toFixed(0)}%)`,
    semanticReason: `Semantic similarity: ${(semanticScore * 100).toFixed(0)}%`,
    matchEvidence,
    missingSkills: [...missingHard, ...missingSoft],
  }
}

// ============================================================================
// Matcher & Scorer Agent
// ============================================================================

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

// ============================================================================
// Interviewer Strategy Agent
// ============================================================================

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

// ============================================================================
// Reporter Agent
// ============================================================================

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

// ============================================================================
// Graph definition
// ============================================================================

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

// ============================================================================
// Exports
// ============================================================================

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
