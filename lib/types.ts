export type Step = 0 | 1 | 2 | 3 | 4

export interface Skill {
  name: string
  score: number
}

export interface Candidate {
  name: string
  score: number
  medal: string
  skills: Skill[]
  strengths: string
  weakness: string
  questions: string[]
}

export interface RequirementProfile {
  role?: string
  hard_skills?: string[]
  soft_skills?: string[]
  years_experience?: number | null
  education?: string | null
  industry_keywords?: string[]
  weights?: Record<string, number>
}

export interface ScoreBreakdown {
  hardSkillScore?: number
  softSkillScore?: number
  experienceScore?: number
  educationScore?: number
  semanticScore?: number
  finalScore?: number
  // BUG-12 FIX: add explainability reason fields that backend already returns
  hardSkillReason?: string
  softSkillReason?: string
  experienceReason?: string
  educationReason?: string
  semanticReason?: string
  matchedSkills?: string[]
  missingSkillsDetail?: string[]
}

export interface LeaderboardEntry {
  id?: string
  rank?: number
  name: string
  years_experience?: number | null
  education?: string | null
  hard_skills?: string[]
  soft_skills?: string[]
  project_summaries?: string[]
  seniority_level?: string
  raw_summary?: string
  scoring_breakdown?: ScoreBreakdown
  // BUG-12 FIX: add match_evidence and missing_skills that backend already returns
  match_evidence?: string[]
  missing_skills?: string[]
  recommendation?: string
  linkedin_outreach?: string
}

export interface InterviewerGuide {
  candidate_name: string
  gaps?: string[]
  technical_questions?: string[]
  behavioral_questions?: string[]
}

export interface WorkflowResult {
  requirement_profile: RequirementProfile
  candidates: LeaderboardEntry[]
  leaderboard: LeaderboardEntry[]
  interviewer_guides: InterviewerGuide[]
  report: string
  vector_store_status: string
  // BUG-11 FIX: node execution traces for ReAct thinking→action→observation display
  node_traces?: Array<{
    node: string
    status: 'success' | 'error'
    duration_seconds: number
    summary?: string
    error?: string
  }>
}
