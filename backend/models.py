"""Shared data models for the recruitment agent pipeline."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class RequirementProfile:
    role: str = "Unknown role"
    hard_skills: list[str] = field(default_factory=list)
    soft_skills: list[str] = field(default_factory=list)
    years_experience: float | None = None
    education: str | None = None
    industry_keywords: list[str] = field(default_factory=list)
    weights: dict[str, float] = field(
        default_factory=lambda: {
            "hard_skills": 0.35,
            "soft_skills": 0.15,
            "experience": 0.20,
            "education": 0.10,
            "semantic_fit": 0.20,
        }
    )
    # Per-skill weights for PRD scoring formula: Score = Σ(Skill_match_i × Weight_i) + bonuses
    # Each skill gets a weight (0.0-1.0). Position in JD implies importance (earlier = higher).
    skill_weights: dict[str, float] = field(default_factory=dict)
    assumptions: list[str] = field(default_factory=list)
    evidence: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "role": self.role,
            "hard_skills": self.hard_skills,
            "soft_skills": self.soft_skills,
            "years_experience": self.years_experience,
            "education": self.education,
            "industry_keywords": self.industry_keywords,
            "weights": self.weights,
            "skill_weights": self.skill_weights,
            "assumptions": self.assumptions,
            "evidence": self.evidence,
        }


@dataclass(slots=True)
class CandidateProfile:
    id: str
    name: str
    email: str = ""
    phone: str = ""
    linkedin_url: str = ""
    years_experience: float | None = None
    education: str | None = None
    hard_skills: list[str] = field(default_factory=list)
    soft_skills: list[str] = field(default_factory=list)
    project_summaries: list[str] = field(default_factory=list)
    seniority_level: str = "Unknown"
    raw_summary: str = ""
    skill_matrix: dict[str, Any] = field(default_factory=dict)
    parsing_quality_score: int = 0
    parsing_warnings: list[str] = field(default_factory=list)
    detected_sections: list[str] = field(default_factory=list)
    source_file: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "phone": self.phone,
            "linkedin_url": self.linkedin_url,
            "years_experience": self.years_experience,
            "education": self.education,
            "hard_skills": self.hard_skills,
            "soft_skills": self.soft_skills,
            "project_summaries": self.project_summaries,
            "seniority_level": self.seniority_level,
            "raw_summary": self.raw_summary,
            "skill_matrix": self.skill_matrix,
            "parsing_quality_score": self.parsing_quality_score,
            "parsing_warnings": self.parsing_warnings,
            "detected_sections": self.detected_sections,
            "source_file": self.source_file,
        }


@dataclass(slots=True)
class ScoreBreakdown:
    # PRD formula: Score = Σ(Skill_match_i × Weight_i) + Experience_bonus + Education_bonus
    # Scaled to 100: skill_score * 70 + experience_bonus (0-15) + education_bonus (0-5) + semantic_bonus (0-10)
    skill_score: float           # 0.0-1.0: per-skill weighted match ratio
    experience_score: float      # 0.0-1.0: years ratio with plateau
    education_score: float       # 0.0-1.0: education level match
    semantic_score: float        # 0.0-1.0: ChromaDB cosine similarity
    final_score: float           # 0.0-100.0: total composite score
    # Legacy dimension scores for backward-compatible frontend display
    hard_skill_score: float = 0.0
    soft_skill_score: float = 0.0
    # Explainability fields: human-readable reason for each dimension
    hard_skill_reason: str = ""
    soft_skill_reason: str = ""
    experience_reason: str = ""
    education_reason: str = ""
    semantic_reason: str = ""
    # Per-skill breakdown for transparency
    matched_skills: list[str] = field(default_factory=list)
    missing_skills_detail: list[str] = field(default_factory=list)
    category_breakdown: dict[str, float] = field(default_factory=dict)
    score_evidence: dict[str, list[str]] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "skillScore": round(self.skill_score, 4),
            "experienceScore": round(self.experience_score, 4),
            "educationScore": round(self.education_score, 4),
            "semanticScore": round(self.semantic_score, 4),
            "finalScore": self.final_score,
            # Legacy fields
            "hardSkillScore": round(self.hard_skill_score, 4),
            "softSkillScore": round(self.soft_skill_score, 4),
            # Reasons
            "hardSkillReason": self.hard_skill_reason,
            "softSkillReason": self.soft_skill_reason,
            "experienceReason": self.experience_reason,
            "educationReason": self.education_reason,
            "semanticReason": self.semantic_reason,
            # Skill details
            "matchedSkills": self.matched_skills,
            "missingSkillsDetail": self.missing_skills_detail,
            "categoryBreakdown": self.category_breakdown,
            "scoreEvidence": self.score_evidence,
        }


@dataclass(slots=True)
class LeaderboardEntry:
    rank: int
    candidate: CandidateProfile
    scoring_breakdown: ScoreBreakdown
    match_evidence: list[str] = field(default_factory=list)
    recommendation: str = ""
    linkedin_outreach: str = ""
    missing_skills: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        payload = self.candidate.to_dict()
        payload["rank"] = self.rank
        payload["scoring_breakdown"] = self.scoring_breakdown.to_dict()
        payload["match_evidence"] = self.match_evidence
        payload["recommendation"] = self.recommendation
        payload["linkedin_outreach"] = self.linkedin_outreach
        payload["missing_skills"] = self.missing_skills
        return payload


@dataclass(slots=True)
class InterviewerGuide:
    candidate_name: str
    gaps: list[str] = field(default_factory=list)
    strengths: list[str] = field(default_factory=list)
    technical_questions: list[str] = field(default_factory=list)
    behavioral_questions: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "candidate_name": self.candidate_name,
            "gaps": self.gaps,
            "strengths": self.strengths,
            "technical_questions": self.technical_questions,
            "behavioral_questions": self.behavioral_questions,
        }


@dataclass(slots=True)
class EvidenceRecord:
    evidence_id: str
    session_id: str
    candidate_id: str = ""
    candidate_name: str = ""
    doc_type: str = ""
    source_file: str = ""
    field: str = ""
    text: str = ""
    confidence: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "evidence_id": self.evidence_id,
            "session_id": self.session_id,
            "candidate_id": self.candidate_id,
            "candidate_name": self.candidate_name,
            "doc_type": self.doc_type,
            "source_file": self.source_file,
            "field": self.field,
            "text": self.text,
            "confidence": self.confidence,
        }


@dataclass(slots=True)
class WorkflowResult:
    requirement_profile: RequirementProfile
    candidates: list[CandidateProfile]
    leaderboard: list[LeaderboardEntry]
    interviewer_guides: list[InterviewerGuide]
    report: str
    vector_store_status: str
    # BUG-11 FIX: expose LangGraph node traces so frontend can render
    # the ReAct thinking→action→observation flow from each pipeline node.
    node_traces: list[dict] = field(default_factory=list)
    session_id: str = ""
    status: str = "success"
    partial_report: bool = False
    errors: list[dict] = field(default_factory=list)
    confidence_scores: dict[str, float] = field(default_factory=dict)
    quality_scores: dict[str, float] = field(default_factory=dict)
    quality_findings: list[dict] = field(default_factory=list)
    special_cases: list[dict] = field(default_factory=list)
    excluded_candidates: list[dict] = field(default_factory=list)
    duplicate_candidates: list[dict] = field(default_factory=list)
    parsing_failures: list[dict] = field(default_factory=list)
    incomplete_candidates: list[dict] = field(default_factory=list)
    missing_jd_requirements: list[str] = field(default_factory=list)
    clarification_questions: list[dict] = field(default_factory=list)
    clarification_answers: dict[str, str] = field(default_factory=dict)
    route_history: list[dict] = field(default_factory=list)
    decision_log: list[dict] = field(default_factory=list)
    human_action_required: bool = False
    pause_reason: str = ""
    assumptions: list[str] = field(default_factory=list)
    workflow_goal: str = ""
    success_criteria: list[str] = field(default_factory=list)
    execution_plan: list[dict] = field(default_factory=list)
    current_plan_step: str = ""
    agent_actions: list[dict] = field(default_factory=list)
    learning_signals: list[dict] = field(default_factory=list)
    human_checkpoints: list[dict] = field(default_factory=list)
    evidence_records: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "session_id": self.session_id,
            "status": self.status,
            "partial_report": self.partial_report,
            "requirement_profile": self.requirement_profile.to_dict() if self.requirement_profile else None,
            "candidates": [candidate.to_dict() for candidate in self.candidates],
            "leaderboard": [entry.to_dict() for entry in self.leaderboard],
            "interviewer_guides": [guide.to_dict() for guide in self.interviewer_guides],
            "report": self.report,
            "vector_store_status": self.vector_store_status,
            # Expose node traces for frontend ReAct display
            "node_traces": self.node_traces,
            "errors": self.errors,
            "confidence_scores": self.confidence_scores,
            "quality_scores": self.quality_scores,
            "quality_findings": self.quality_findings,
            "special_cases": self.special_cases,
            "excluded_candidates": self.excluded_candidates,
            "duplicate_candidates": self.duplicate_candidates,
            "parsing_failures": self.parsing_failures,
            "incomplete_candidates": self.incomplete_candidates,
            "missing_jd_requirements": self.missing_jd_requirements,
            "clarification_questions": self.clarification_questions,
            "clarification_answers": self.clarification_answers,
            "route_history": self.route_history,
            "decision_log": self.decision_log,
            "human_action_required": self.human_action_required,
            "pause_reason": self.pause_reason,
            "assumptions": self.assumptions,
            "workflow_goal": self.workflow_goal,
            "success_criteria": self.success_criteria,
            "execution_plan": self.execution_plan,
            "current_plan_step": self.current_plan_step,
            "agent_actions": self.agent_actions,
            "learning_signals": self.learning_signals,
            "human_checkpoints": self.human_checkpoints,
            "evidence_records": self.evidence_records,
        }
