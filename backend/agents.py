"""Agent implementations for modules A through E.

The agents follow the workflow in skills/agent_workflow.md:
A. JD Analyst
B. Resume Ingestor
C. Matcher & Scorer
D. Interviewer Strategy
E. Reporter
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import asdict
from typing import Iterable

from .models import (
    CandidateProfile,
    InterviewerGuide,
    LeaderboardEntry,
    RequirementProfile,
    ScoreBreakdown,
)


HARD_SKILL_KEYWORDS = [
    "python",
    "sql",
    "javascript",
    "typescript",
    "java",
    "c++",
    "c#",
    "go",
    "rust",
    "react",
    "next.js",
    "node.js",
    "fastapi",
    "django",
    "flask",
    "aws",
    "azure",
    "gcp",
    "docker",
    "kubernetes",
    "terraform",
    "postgresql",
    "mysql",
    "mongodb",
    "redis",
    "spark",
    "pandas",
    "numpy",
    "pytorch",
    "tensorflow",
    "langchain",
    "llm",
    "rag",
    "machine learning",
    "data engineering",
    "system design",
    "distributed systems",
    "microservices",
    "api",
    "etl",
    "ci/cd",
]

SOFT_SKILL_KEYWORDS = [
    "communication",
    "leadership",
    "collaboration",
    "teamwork",
    "stakeholder management",
    "mentoring",
    "problem solving",
    "ownership",
    "adaptability",
    "cross-functional",
    "presentation",
    "analytical thinking",
]

INDUSTRY_KEYWORDS = [
    "fintech",
    "healthcare",
    "ecommerce",
    "retail",
    "banking",
    "insurance",
    "saas",
    "ai",
    "recruitment",
    "hr",
    "logistics",
    "education",
    "gaming",
    "cybersecurity",
    "cloud",
]

EDUCATION_PATTERNS = [
    (r"\b(phd|doctorate)\b", "PhD"),
    (r"\b(master|msc|m\.s\.|mba)\b", "Master's degree"),
    (r"\b(bachelor|bsc|b\.s\.|degree)\b", "Bachelor's degree"),
    (r"\b(diploma|associate)\b", "Diploma"),
]


def _normalize_skill(skill: str) -> str:
    aliases = {
        "next.js": "Next.js",
        "node.js": "Node.js",
        "ci/cd": "CI/CD",
        "api": "API",
        "llm": "LLM",
        "rag": "RAG",
        "c++": "C++",
        "c#": "C#",
        "aws": "AWS",
        "ai": "AI",
        "gcp": "GCP",
        "saas": "SaaS",
        "sql": "SQL",
    }
    return aliases.get(skill.lower(), skill.title())


def _find_keywords(text: str, keywords: Iterable[str]) -> list[str]:
    lowered = text.lower()
    found = []
    for keyword in keywords:
        pattern = r"(?<![a-z0-9+#])" + re.escape(keyword.lower()) + r"(?![a-z0-9+#])"
        if re.search(pattern, lowered):
            found.append(_normalize_skill(keyword))
    return sorted(set(found), key=str.lower)


def _extract_years(text: str) -> float | None:
    patterns = [
        r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years|yrs)\s+(?:of\s+)?experience",
        r"experience\s*(?:of|:)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years|yrs)",
        r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years|yrs)",
    ]
    years = []
    for pattern in patterns:
        years.extend(float(match) for match in re.findall(pattern, text, flags=re.I))
    return max(years) if years else None


def _extract_education(text: str) -> str | None:
    for pattern, label in EDUCATION_PATTERNS:
        if re.search(pattern, text, flags=re.I):
            return label
    return None


def _extract_role(job_description: str) -> str:
    title_patterns = [
        r"(?:job title|role|position)\s*:\s*([^\n\r]+)",
        r"we are hiring (?:a|an)?\s*([^\n\r.]+)",
        r"looking for (?:a|an)?\s*([^\n\r.]+)",
    ]
    for pattern in title_patterns:
        match = re.search(pattern, job_description, flags=re.I)
        if match:
            return match.group(1).strip(" -:")[:80]
    first_line = next((line.strip() for line in job_description.splitlines() if line.strip()), "")
    return first_line[:80] if first_line else "Unknown role"


def _dedupe(items: Iterable[str]) -> list[str]:
    seen = set()
    output = []
    for item in items:
        clean = item.strip()
        key = clean.lower()
        if clean and key not in seen:
            seen.add(key)
            output.append(clean)
    return output


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9+#.-]+", text.lower())


def _cosine_from_counts(left: Counter[str], right: Counter[str]) -> float:
    shared = set(left) & set(right)
    numerator = sum(left[token] * right[token] for token in shared)
    left_norm = math.sqrt(sum(value * value for value in left.values()))
    right_norm = math.sqrt(sum(value * value for value in right.values()))
    if not left_norm or not right_norm:
        return 0.0
    return numerator / (left_norm * right_norm)


class JDAnalystAgent:
    """Module A: extracts a weighted Requirement_Profile from raw JD text."""

    def run(self, job_description: str) -> RequirementProfile:
        hard_skills = _find_keywords(job_description, HARD_SKILL_KEYWORDS)
        soft_skills = _find_keywords(job_description, SOFT_SKILL_KEYWORDS)
        industry_keywords = _find_keywords(job_description, INDUSTRY_KEYWORDS)
        years = _extract_years(job_description)
        education = _extract_education(job_description)
        weights = self._assign_weights(hard_skills, soft_skills, years, education)

        return RequirementProfile(
            role=_extract_role(job_description),
            hard_skills=hard_skills,
            soft_skills=soft_skills,
            years_experience=years,
            education=education,
            industry_keywords=industry_keywords,
            weights=weights,
        )

    @staticmethod
    def _assign_weights(
        hard_skills: list[str],
        soft_skills: list[str],
        years: float | None,
        education: str | None,
    ) -> dict[str, float]:
        weights = {
            "hard_skills": 0.35 if hard_skills else 0.25,
            "soft_skills": 0.15 if soft_skills else 0.10,
            "experience": 0.20 if years else 0.15,
            "education": 0.10 if education else 0.05,
            "semantic_fit": 0.20,
        }
        total = sum(weights.values())
        return {key: round(value / total, 4) for key, value in weights.items()}


class ResumeIngestorAgent:
    """Module B: normalizes raw resume text into candidate Skill_Matrix data."""

    def run(
        self,
        resume_texts: list[str],
        requirement_profile: RequirementProfile,
    ) -> list[CandidateProfile]:
        candidates = []
        for index, resume_text in enumerate(resume_texts, start=1):
            candidates.append(self._parse_resume(index, resume_text, requirement_profile))
        return candidates

    def _parse_resume(
        self,
        index: int,
        resume_text: str,
        requirement_profile: RequirementProfile,
    ) -> CandidateProfile:
        hard_pool = _dedupe(requirement_profile.hard_skills + _find_keywords(resume_text, HARD_SKILL_KEYWORDS))
        soft_pool = _dedupe(requirement_profile.soft_skills + _find_keywords(resume_text, SOFT_SKILL_KEYWORDS))
        resume_hard = _find_keywords(resume_text, [skill.lower() for skill in hard_pool])
        resume_soft = _find_keywords(resume_text, [skill.lower() for skill in soft_pool])
        years = _extract_years(resume_text)

        return CandidateProfile(
            id=f"candidate-{index}",
            name=self._extract_name(resume_text, index),
            years_experience=years,
            education=_extract_education(resume_text),
            hard_skills=resume_hard,
            soft_skills=resume_soft,
            project_summaries=self._extract_projects(resume_text),
            seniority_level=self._seniority_from_years(years),
            raw_summary=self._summarize(resume_text),
        )

    @staticmethod
    def _extract_name(resume_text: str, index: int) -> str:
        match = re.search(r"(?:name|candidate)\s*:\s*([^\n\r]+)", resume_text, flags=re.I)
        if match:
            return match.group(1).strip()[:80]

        for line in resume_text.splitlines():
            clean = line.strip()
            if clean and len(clean.split()) <= 5 and not re.search(r"resume|profile|summary", clean, flags=re.I):
                return clean[:80]
        return f"Candidate {index}"

    @staticmethod
    def _extract_projects(resume_text: str) -> list[str]:
        lines = [line.strip(" -\t") for line in resume_text.splitlines() if line.strip()]
        project_lines = [
            line
            for line in lines
            if re.search(r"\b(project|built|led|designed|implemented|developed|launched)\b", line, flags=re.I)
        ]
        return project_lines[:5]

    @staticmethod
    def _seniority_from_years(years: float | None) -> str:
        if years is None:
            return "Unknown"
        if years >= 8:
            return "Principal / Staff"
        if years >= 5:
            return "Senior"
        if years >= 2:
            return "Mid-level"
        return "Junior"

    @staticmethod
    def _summarize(resume_text: str) -> str:
        compact = re.sub(r"\s+", " ", resume_text).strip()
        return compact[:800]


class MatcherScorerAgent:
    """Module C: applies semantic similarity and weighted logical scoring."""

    def run(
        self,
        job_description: str,
        requirement_profile: RequirementProfile,
        candidates: list[CandidateProfile],
    ) -> tuple[list[LeaderboardEntry], str]:
        jd_counter = Counter(_tokenize(job_description + " " + " ".join(requirement_profile.hard_skills)))
        leaderboard = []

        for candidate in candidates:
            candidate_counter = Counter(_tokenize(" ".join(map(str, asdict(candidate).values()))))
            semantic_score = _cosine_from_counts(jd_counter, candidate_counter)
            breakdown = self._score_candidate(requirement_profile, candidate, semantic_score)
            leaderboard.append(LeaderboardEntry(rank=0, candidate=candidate, scoring_breakdown=breakdown))

        leaderboard.sort(key=lambda entry: entry.scoring_breakdown.final_score, reverse=True)
        for rank, entry in enumerate(leaderboard, start=1):
            entry.rank = rank

        return leaderboard, "local_counter_vector_similarity"

    @staticmethod
    def _score_candidate(
        requirement_profile: RequirementProfile,
        candidate: CandidateProfile,
        semantic_score: float,
    ) -> ScoreBreakdown:
        required_hard = {skill.lower() for skill in requirement_profile.hard_skills}
        required_soft = {skill.lower() for skill in requirement_profile.soft_skills}
        candidate_hard = {skill.lower() for skill in candidate.hard_skills}
        candidate_soft = {skill.lower() for skill in candidate.soft_skills}

        hard_skill_score = len(required_hard & candidate_hard) / len(required_hard) if required_hard else 0.5
        soft_skill_score = len(required_soft & candidate_soft) / len(required_soft) if required_soft else 0.5
        experience_score = (
            min(1.0, (candidate.years_experience or 0) / requirement_profile.years_experience)
            if requirement_profile.years_experience
            else 0.6
        )
        education_score = MatcherScorerAgent._education_match(requirement_profile.education, candidate.education)
        weights = requirement_profile.weights

        final = (
            weights.get("hard_skills", 0.35) * hard_skill_score
            + weights.get("soft_skills", 0.15) * soft_skill_score
            + weights.get("experience", 0.20) * experience_score
            + weights.get("education", 0.10) * education_score
            + weights.get("semantic_fit", 0.20) * semantic_score
        )

        return ScoreBreakdown(
            hard_skill_score=round(hard_skill_score, 4),
            soft_skill_score=round(soft_skill_score, 4),
            experience_score=round(experience_score, 4),
            education_score=round(education_score, 4),
            semantic_score=round(semantic_score, 4),
            final_score=round(final * 100),
        )

    @staticmethod
    def _education_match(required: str | None, candidate: str | None) -> float:
        if not required:
            return 0.6
        if not candidate:
            return 0.0
        order = {"Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4}
        return 1.0 if order.get(candidate, 0) >= order.get(required, 0) else 0.5


class InterviewerStrategyAgent:
    """Module D: generates targeted interview probes from scoring gaps."""

    def run(
        self,
        requirement_profile: RequirementProfile,
        leaderboard: list[LeaderboardEntry],
    ) -> list[InterviewerGuide]:
        return [self._guide_for(requirement_profile, entry) for entry in leaderboard]

    def _guide_for(self, requirement_profile: RequirementProfile, entry: LeaderboardEntry) -> InterviewerGuide:
        candidate = entry.candidate
        missing_hard = self._missing(requirement_profile.hard_skills, candidate.hard_skills)
        missing_soft = self._missing(requirement_profile.soft_skills, candidate.soft_skills)
        gaps = []
        if missing_hard:
            gaps.append("Hard skill gaps: " + ", ".join(missing_hard))
        if missing_soft:
            gaps.append("Soft skill gaps: " + ", ".join(missing_soft))
        if requirement_profile.years_experience and (candidate.years_experience or 0) < requirement_profile.years_experience:
            gaps.append(
                f"Experience below target: {candidate.years_experience or 0:g} vs "
                f"{requirement_profile.years_experience:g} years"
            )
        if entry.scoring_breakdown.semantic_score < 0.35:
            gaps.append("Resume language has low semantic overlap with the job expectations")

        return InterviewerGuide(
            candidate_name=candidate.name,
            gaps=gaps or ["No major gaps detected from the available resume text"],
            technical_questions=self._technical_questions(requirement_profile, missing_hard),
            behavioral_questions=self._behavioral_questions(missing_soft),
        )

    @staticmethod
    def _missing(required: list[str], actual: list[str]) -> list[str]:
        actual_keys = {item.lower() for item in actual}
        return [item for item in required if item.lower() not in actual_keys]

    @staticmethod
    def _technical_questions(requirement_profile: RequirementProfile, missing_hard: list[str]) -> list[str]:
        focus_skills = missing_hard[:3] or requirement_profile.hard_skills[:3] or ["the most relevant technical domain"]
        questions = [
            f"Walk me through a production project where you used {skill}. What trade-offs did you make?"
            for skill in focus_skills
        ]
        questions.append("Describe the most complex technical failure you diagnosed and how you resolved it.")
        return questions[:4]

    @staticmethod
    def _behavioral_questions(missing_soft: list[str]) -> list[str]:
        focus = missing_soft[:2] or ["communication", "cross-functional collaboration"]
        return [
            f"Tell me about a time you demonstrated {skill} under pressure."
            for skill in focus
        ] + ["How do you keep stakeholders aligned when requirements change late in delivery?"]


class ReporterAgent:
    """Module E: aggregates all pipeline outputs into a hiring manager report."""

    def run(
        self,
        requirement_profile: RequirementProfile,
        leaderboard: list[LeaderboardEntry],
        interviewer_guides: list[InterviewerGuide],
        vector_store_status: str,
    ) -> str:
        lines = [
            "# Final Hiring Manager Report",
            "",
            "## Requirement Profile",
            f"- Role: {requirement_profile.role}",
            f"- Hard skills: {self._join(requirement_profile.hard_skills)}",
            f"- Soft skills: {self._join(requirement_profile.soft_skills)}",
            f"- Years of experience: {requirement_profile.years_experience or 'Not specified'}",
            f"- Education: {requirement_profile.education or 'Not specified'}",
            f"- Industry keywords: {self._join(requirement_profile.industry_keywords)}",
            f"- Weights: {requirement_profile.weights}",
            "",
            "## Ranked Candidate Leaderboard",
        ]

        for entry in leaderboard:
            score = entry.scoring_breakdown
            lines.extend(
                [
                    f"{entry.rank}. {entry.candidate.name} - {score.final_score}/100",
                    (
                        f"   - Breakdown: hard skills {score.hard_skill_score:.2f}, "
                        f"soft skills {score.soft_skill_score:.2f}, experience {score.experience_score:.2f}, "
                        f"education {score.education_score:.2f}, semantic fit {score.semantic_score:.2f}"
                    ),
                    f"   - Seniority: {entry.candidate.seniority_level}",
                ]
            )

        top = leaderboard[0] if leaderboard else None
        lines.extend(["", "## Recommendation"])
        if top:
            lines.append(f"Recommend prioritizing {top.candidate.name} with a score of {top.scoring_breakdown.final_score}/100.")
        else:
            lines.append("No candidates were available to rank.")

        guide_by_name = {guide.candidate_name: guide for guide in interviewer_guides}
        lines.extend(["", "## Interviewer Guides"])
        for entry in leaderboard[:3]:
            guide = guide_by_name.get(entry.candidate.name)
            if not guide:
                continue
            lines.extend(
                [
                    f"### {guide.candidate_name}",
                    f"- Gaps: {self._join(guide.gaps)}",
                    "- Technical questions:",
                    *[f"  - {question}" for question in guide.technical_questions],
                    "- Behavioral questions:",
                    *[f"  - {question}" for question in guide.behavioral_questions],
                ]
            )

        lines.extend(["", "## Search/Scoring Note", f"- Semantic matching status: {vector_store_status}"])
        return "\n".join(lines)

    @staticmethod
    def _join(items: list[str]) -> str:
        return ", ".join(items) if items else "None detected"
