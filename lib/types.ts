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
}
