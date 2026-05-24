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
        }


@dataclass(slots=True)
class CandidateProfile:
    id: str
    name: str
    years_experience: float | None = None
    education: str | None = None
    hard_skills: list[str] = field(default_factory=list)
    soft_skills: list[str] = field(default_factory=list)
    project_summaries: list[str] = field(default_factory=list)
    seniority_level: str = "Unknown"
    raw_summary: str = ""
    skill_matrix: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "years_experience": self.years_experience,
            "education": self.education,
            "hard_skills": self.hard_skills,
            "soft_skills": self.soft_skills,
            "project_summaries": self.project_summaries,
            "seniority_level": self.seniority_level,
            "raw_summary": self.raw_summary,
            "skill_matrix": self.skill_matrix,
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

    def to_dict(self) -> dict[str, Any]:
        return {
            "requirement_profile": self.requirement_profile.to_dict(),
            "candidates": [candidate.to_dict() for candidate in self.candidates],
            "leaderboard": [entry.to_dict() for entry in self.leaderboard],
            "interviewer_guides": [guide.to_dict() for guide in self.interviewer_guides],
            "report": self.report,
            "vector_store_status": self.vector_store_status,
            # Expose node traces for frontend ReAct display
            "node_traces": self.node_traces,
        }
