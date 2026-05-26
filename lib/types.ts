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
  skill_weights?: Record<string, number>
  assumptions?: string[]
  evidence?: Array<Record<string, unknown>>
}

export interface ScoreBreakdown {
  hardSkillScore?: number
  softSkillScore?: number
  experienceScore?: number
  educationScore?: number
  semanticScore?: number
  finalScore?: number
  hardSkillReason?: string
  softSkillReason?: string
  experienceReason?: string
  educationReason?: string
  semanticReason?: string
  matchedSkills?: string[]
  missingSkillsDetail?: string[]
  categoryBreakdown?: Record<string, number>
  scoreEvidence?: Record<string, string[]>
}

export interface LeaderboardEntry {
  id?: string
  rank?: number
  name: string
  email?: string
  phone?: string
  linkedin_url?: string
  years_experience?: number | null
  education?: string | null
  hard_skills?: string[]
  soft_skills?: string[]
  project_summaries?: string[]
  seniority_level?: string
  raw_summary?: string
  parsing_quality_score?: number
  parsing_warnings?: string[]
  detected_sections?: string[]
  source_file?: string | null
  scoring_breakdown?: ScoreBreakdown
  match_evidence?: string[]
  missing_skills?: string[]
  recommendation?: string
  linkedin_outreach?: string
}

export interface OutreachEvent {
  event_id: string
  session_id: string
  candidate_id?: string
  candidate_name?: string
  channel: "email" | "linkedin"
  message_type?: string
  recipient?: string
  original_recipient?: string
  subject?: string
  status: "preview" | "sent" | "sent_demo" | "failed" | "simulated" | "confirmation_required"
  provider_message_id?: string
  provider_response?: string
  provider_accepted?: string[]
  provider_rejected?: string[]
  reason?: string
  linkedin_url?: string
  message?: string
  email_content_agent?: Record<string, unknown> | null
  created_at: string
}

export interface InterviewerGuide {
  candidate_name: string
  gaps?: string[]
  technical_questions?: string[]
  behavioral_questions?: string[]
}

export interface WorkflowResult {
  session_id?: string
  status?: string
  partial_report?: boolean
  requirement_profile: RequirementProfile
  candidates: LeaderboardEntry[]
  leaderboard: LeaderboardEntry[]
  interviewer_guides: InterviewerGuide[]
  report: string
  parsed_resumes?: Array<{
    file_name: string
    text: string
  }>
  vector_store_status: string
  node_traces?: Array<{
    node: string
    status: 'success' | 'failed' | 'partial' | 'low_confidence' | 'error'
    duration_seconds: number
    summary?: string
    error?: string
    confidence?: number
    attempt?: number
    validation_errors?: string[]
  }>
  errors?: Array<{ node: string; message: string }>
  confidence_scores?: Record<string, number>
  quality_scores?: Record<string, number>
  quality_findings?: Array<Record<string, unknown>>
  special_cases?: Array<Record<string, unknown>>
  excluded_candidates?: Array<Record<string, unknown>>
  duplicate_candidates?: Array<Record<string, unknown>>
  parsing_failures?: Array<Record<string, unknown>>
  incomplete_candidates?: Array<Record<string, unknown>>
  missing_jd_requirements?: string[]
  clarification_questions?: Array<{
    id: string
    question: string
    reason: string
  }>
  clarification_answers?: Record<string, string>
  route_history?: Array<Record<string, unknown>>
  decision_log?: Array<Record<string, unknown>>
  human_action_required?: boolean
  pause_reason?: string
  assumptions?: string[]
  workflow_goal?: string
  success_criteria?: string[]
  execution_plan?: Array<Record<string, unknown>>
  current_plan_step?: string
  agent_actions?: Array<Record<string, unknown>>
  learning_signals?: Array<Record<string, unknown>>
  human_checkpoints?: Array<Record<string, unknown>>
  evidence_records?: Array<Record<string, unknown>>
  outreach_events?: OutreachEvent[]
}
