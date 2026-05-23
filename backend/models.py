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

    def to_dict(self) -> dict[str, Any]:
        return {
            "role": self.role,
            "hard_skills": self.hard_skills,
            "soft_skills": self.soft_skills,
            "years_experience": self.years_experience,
            "education": self.education,
            "industry_keywords": self.industry_keywords,
            "weights": self.weights,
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
    hard_skill_score: float
    soft_skill_score: float
    experience_score: float
    education_score: float
    semantic_score: float
    final_score: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "hardSkillScore": self.hard_skill_score,
            "softSkillScore": self.soft_skill_score,
            "experienceScore": self.experience_score,
            "educationScore": self.education_score,
            "semanticScore": self.semantic_score,
            "finalScore": self.final_score,
        }


@dataclass(slots=True)
class LeaderboardEntry:
    rank: int
    candidate: CandidateProfile
    scoring_breakdown: ScoreBreakdown
    match_evidence: list[str] = field(default_factory=list)
    recommendation: str = ""
    linkedin_outreach: str = ""

    def to_dict(self) -> dict[str, Any]:
        payload = self.candidate.to_dict()
        payload["rank"] = self.rank
        payload["scoring_breakdown"] = self.scoring_breakdown.to_dict()
        payload["match_evidence"] = self.match_evidence
        payload["recommendation"] = self.recommendation
        payload["linkedin_outreach"] = self.linkedin_outreach
        return payload


@dataclass(slots=True)
class InterviewerGuide:
    candidate_name: str
    gaps: list[str] = field(default_factory=list)
    technical_questions: list[str] = field(default_factory=list)
    behavioral_questions: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "candidate_name": self.candidate_name,
            "gaps": self.gaps,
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

    def to_dict(self) -> dict[str, Any]:
        return {
            "requirement_profile": self.requirement_profile.to_dict(),
            "candidates": [candidate.to_dict() for candidate in self.candidates],
            "leaderboard": [entry.to_dict() for entry in self.leaderboard],
            "interviewer_guides": [guide.to_dict() for guide in self.interviewer_guides],
            "report": self.report,
            "vector_store_status": self.vector_store_status,
        }
