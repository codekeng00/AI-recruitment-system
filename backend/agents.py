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
import os
import re
from collections import Counter
from dataclasses import asdict
from typing import Iterable
from urllib.parse import urlparse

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

KEYWORD_ALIASES = {
    "communication": ["communicated", "communicates", "presentation", "stakeholder", "stakeholders", "written"],
    "leadership": ["led", "lead", "leading", "managed", "manager", "mentored", "owned", "ownership"],
    "collaboration": ["collaborated", "cross-functional", "cross functional", "partnered"],
    "teamwork": ["team", "teams", "teammates"],
    "problem solving": ["troubleshot", "debugged", "resolved", "diagnosed"],
    "mentoring": ["mentored", "coached", "trained"],
    "stakeholder management": ["stakeholders", "stakeholder alignment", "business partners"],
    "analytical thinking": ["analysis", "analytics", "analytical"],
    "langchain": ["langchain", "lang chain"],
    "machine learning": ["ml", "models", "modeling"],
    "data engineering": ["pipelines", "data pipeline", "etl"],
    "system design": ["architecture", "architected"],
}

BIAS_PATTERNS = [
    r"\b(?:male|female|man|woman|nonbinary|non-binary)\b",
    r"\b(?:asian|black|white|hispanic|latino|latina|malay|chinese|indian)\b",
    r"\b(?:muslim|christian|buddhist|hindu|jewish)\b",
    r"\b(?:single|married|divorced)\b",
    r"\b(?:age|aged)\s*[:\-]?\s*\d{1,3}\b",
    r"\b\d{1,3}\s*(?:years old|y/o)\b",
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

VECTOR_SIZE = 384
COLLECTION_NAME = "candidate_profiles"


def _normalize_skill(skill: str) -> str:
    aliases = {
        "langchain": "LangChain",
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
        normalized_keyword = keyword.lower()
        terms = [normalized_keyword, *KEYWORD_ALIASES.get(normalized_keyword, [])]
        if any(_contains_term(lowered, term) for term in terms):
            found.append(_normalize_skill(keyword))
    return sorted(set(found), key=str.lower)


def _contains_term(lowered_text: str, term: str) -> bool:
    pattern = r"(?<![a-z0-9+#])" + re.escape(term.lower()) + r"(?![a-z0-9+#])"
    return bool(re.search(pattern, lowered_text))


def _redact_bias_attributes(text: str) -> str:
    redacted = text
    for pattern in BIAS_PATTERNS:
        redacted = re.sub(pattern, "[redacted]", redacted, flags=re.I)
    return redacted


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
            return re.split(r"[.;\n\r]", match.group(1).strip(" -:"))[0][:80]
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


def _hash_embedding(text: str) -> list[float]:
    vector = [0.0] * VECTOR_SIZE
    for token in _tokenize(text):
        hash_value = 2166136261
        for char in token:
            hash_value ^= ord(char)
            hash_value = (hash_value * 16777619) & 0xFFFFFFFF
        vector[abs(hash_value) % VECTOR_SIZE] += 1.0

    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def _cosine_from_vectors(left: list[float], right: list[float]) -> float:
    return sum(left_value * right_value for left_value, right_value in zip(left, right))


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
        clean_resume_text = _redact_bias_attributes(resume_text)
        hard_pool = _dedupe(requirement_profile.hard_skills + HARD_SKILL_KEYWORDS)
        soft_pool = _dedupe(requirement_profile.soft_skills + SOFT_SKILL_KEYWORDS)
        resume_hard = _find_keywords(clean_resume_text, [skill.lower() for skill in hard_pool])
        resume_soft = _find_keywords(clean_resume_text, [skill.lower() for skill in soft_pool])
        years = _extract_years(resume_text)

        return CandidateProfile(
            id=f"candidate-{index}",
            name=self._extract_name(resume_text, index),
            years_experience=years,
            education=_extract_education(clean_resume_text),
            hard_skills=resume_hard,
            soft_skills=resume_soft,
            project_summaries=self._extract_projects(clean_resume_text),
            seniority_level=self._seniority_from_years(years),
            raw_summary=self._summarize(clean_resume_text),
            skill_matrix={
                "matched_hard_skills": self._matched(requirement_profile.hard_skills, resume_hard),
                "matched_soft_skills": self._matched(requirement_profile.soft_skills, resume_soft),
                "missing_hard_skills": self._missing(requirement_profile.hard_skills, resume_hard),
                "missing_soft_skills": self._missing(requirement_profile.soft_skills, resume_soft),
            },
        )

    @staticmethod
    def _extract_name(resume_text: str, index: int) -> str:
        label_match = re.search(
            r"^\s*(?:full\s+name|candidate\s+name|candidate|name|resume\s*\d*)\s*[:\-]\s*([^\n\r]+)",
            resume_text,
            flags=re.I | re.M,
        )
        if label_match:
            name = ResumeIngestorAgent._clean_candidate_name(label_match.group(1))
            if name:
                return name

        for line in resume_text.splitlines():
            name = ResumeIngestorAgent._clean_candidate_name(line)
            if name and ResumeIngestorAgent._looks_like_person_name(name):
                return name
        return f"Candidate {index}"

    @staticmethod
    def _clean_candidate_name(text: str) -> str:
        clean = re.sub(r"\s+", " ", text).strip(" \t:-|")
        if not clean:
            return ""
        clean = re.split(r"\s{2,}|\s[|\u2022]\s|\t", clean, maxsplit=1)[0].strip(" \t:-|")
        clean = re.sub(r"\s*\([^)]*\)\s*$", "", clean).strip(" \t:-|")
        clean = re.sub(
            r"\s*(?:email|phone|mobile|tel|linkedin|github|portfolio)\s*[:\-].*$",
            "",
            clean,
            flags=re.I,
        ).strip(" \t:-|")
        return clean[:80]

    @staticmethod
    def _looks_like_person_name(text: str) -> bool:
        if not text or len(text) > 80:
            return False
        if re.search(r"[@/\\]|\d", text):
            return False
        if re.search(r"[.!?;]", text):
            return False
        if re.search(
            r"\b(?:resume|curriculum vitae|cv|profile|summary|objective|experience|employment|"
            r"education|skills?|technical|projects?|certifications?|contact|phone|email|"
            r"linkedin|github|portfolio|developer|engineer|manager|analyst|consultant|"
            r"python|java|javascript|typescript|sql|aws|react|node)\b",
            text,
            flags=re.I,
        ):
            return False
        tokens = text.split()
        if not 2 <= len(tokens) <= 5:
            return False
        name_token = r"[A-Za-z][A-Za-z'.-]*"
        return all(re.fullmatch(name_token, token) for token in tokens)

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

    @staticmethod
    def _matched(required: list[str], actual: list[str]) -> list[str]:
        actual_keys = {item.lower() for item in actual}
        return [item for item in required if item.lower() in actual_keys]

    @staticmethod
    def _missing(required: list[str], actual: list[str]) -> list[str]:
        actual_keys = {item.lower() for item in actual}
        return [item for item in required if item.lower() not in actual_keys]


class MatcherScorerAgent:
    """Module C: applies semantic similarity and weighted logical scoring."""

    def run(
        self,
        job_description: str,
        requirement_profile: RequirementProfile,
        candidates: list[CandidateProfile],
    ) -> tuple[list[LeaderboardEntry], str]:
        semantic_scores, vector_store_status = self._semantic_scores(job_description, requirement_profile, candidates)
        leaderboard = []

        for index, candidate in enumerate(candidates):
            semantic_score = semantic_scores[index] if index < len(semantic_scores) else 0.0
            breakdown = self._score_candidate(requirement_profile, candidate, semantic_score)
            evidence = self._match_evidence(requirement_profile, candidate, breakdown)
            leaderboard.append(
                LeaderboardEntry(
                    rank=0,
                    candidate=candidate,
                    scoring_breakdown=breakdown,
                    match_evidence=evidence,
                    recommendation=self._recommendation(requirement_profile, candidate, breakdown, evidence),
                    linkedin_outreach=self._linkedin_outreach(requirement_profile, candidate),
                )
            )

        leaderboard.sort(key=lambda entry: entry.scoring_breakdown.final_score, reverse=True)
        for rank, entry in enumerate(leaderboard, start=1):
            entry.rank = rank

        return leaderboard, vector_store_status

    @staticmethod
    def _semantic_scores(
        job_description: str,
        requirement_profile: RequirementProfile,
        candidates: list[CandidateProfile],
    ) -> tuple[list[float], str]:
        jd_text = job_description + " " + " ".join(requirement_profile.hard_skills)
        jd_embedding = _hash_embedding(jd_text)
        candidate_texts = [" ".join(map(str, asdict(candidate).values())) for candidate in candidates]
        candidate_embeddings = [_hash_embedding(text) for text in candidate_texts]
        fallback_scores = [_cosine_from_vectors(jd_embedding, embedding) for embedding in candidate_embeddings]

        try:
            import chromadb
        except ImportError:
            jd_counter = Counter(_tokenize(jd_text))
            return (
                [
                    _cosine_from_counts(jd_counter, Counter(_tokenize(candidate_text)))
                    for candidate_text in candidate_texts
                ],
                "chroma_unavailable:package_missing; local_counter_vector_similarity_fallback",
            )

        try:
            chroma_url = os.getenv("CHROMA_URL", "http://localhost:8000")
            parsed = urlparse(chroma_url)
            client = chromadb.HttpClient(
                host=parsed.hostname or "localhost",
                port=parsed.port or 8000,
                ssl=parsed.scheme == "https",
            )
            collection = client.get_or_create_collection(COLLECTION_NAME)
            collection.upsert(
                ids=[candidate.id for candidate in candidates],
                documents=candidate_texts,
                metadatas=[{"name": candidate.name} for candidate in candidates],
                embeddings=candidate_embeddings,
            )
            query = collection.query(query_embeddings=[jd_embedding], n_results=len(candidates))
            ids = query.get("ids", [[]])[0]
            distances = query.get("distances", [[]])[0]
            by_id = {
                candidate_id: max(0.0, 1.0 - float(distances[index]))
                for index, candidate_id in enumerate(ids)
            }
            return [by_id.get(candidate.id, 0.0) for candidate in candidates], f"chroma:{chroma_url}"
        except Exception as exc:
            return fallback_scores, f"chroma_unavailable:{exc}; local_hash_vector_similarity_fallback"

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

    @staticmethod
    def _match_evidence(
        requirement_profile: RequirementProfile,
        candidate: CandidateProfile,
        breakdown: ScoreBreakdown,
    ) -> list[str]:
        matrix = candidate.skill_matrix
        evidence = []
        matched_hard = matrix.get("matched_hard_skills", [])
        matched_soft = matrix.get("matched_soft_skills", [])
        if matched_hard:
            evidence.append("Matched hard skills: " + ", ".join(matched_hard))
        if matched_soft:
            evidence.append("Matched soft skills: " + ", ".join(matched_soft))
        if requirement_profile.years_experience and candidate.years_experience:
            if candidate.years_experience >= requirement_profile.years_experience:
                evidence.append(
                    f"Experience meets target: {candidate.years_experience:g} years "
                    f"vs {requirement_profile.years_experience:g} required"
                )
            else:
                evidence.append(
                    f"Experience below target: {candidate.years_experience:g} years "
                    f"vs {requirement_profile.years_experience:g} required"
                )
        if breakdown.education_score >= 1.0 and candidate.education:
            evidence.append(f"Education meets requirement: {candidate.education}")
        if breakdown.semantic_score >= 0.35:
            evidence.append("Resume language has strong semantic overlap with the JD")
        elif breakdown.semantic_score > 0:
            evidence.append("Resume language has limited semantic overlap with the JD")
        return evidence or ["Insufficient structured evidence extracted from resume text"]

    @staticmethod
    def _recommendation(
        requirement_profile: RequirementProfile,
        candidate: CandidateProfile,
        breakdown: ScoreBreakdown,
        evidence: list[str],
    ) -> str:
        role = requirement_profile.role if requirement_profile.role != "Unknown role" else "this role"
        if breakdown.final_score >= 75:
            stance = "Strongly prioritize"
        elif breakdown.final_score >= 55:
            stance = "Consider"
        else:
            stance = "Keep as a backup"
        support = evidence[0] if evidence else f"{candidate.name} has a partial match for {role}"
        return f"{stance} {candidate.name} for {role}: {support}."

    @staticmethod
    def _linkedin_outreach(requirement_profile: RequirementProfile, candidate: CandidateProfile) -> str:
        role = requirement_profile.role if requirement_profile.role != "Unknown role" else "an opening on our team"
        skills = candidate.skill_matrix.get("matched_hard_skills") or candidate.hard_skills[:3]
        skill_note = f" Your experience with {', '.join(skills[:3])} stood out." if skills else ""
        return (
            f"Hi {candidate.name}, I came across your profile and thought {role} could be a strong fit."
            f"{skill_note} Would you be open to a brief conversation this week?"
        )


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
                    f"   - Evidence: {self._join(entry.match_evidence)}",
                ]
            )

        top = leaderboard[0] if leaderboard else None
        lines.extend(["", "## Recommendation"])
        if top:
            lines.append(top.recommendation)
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
                    f"- Why choose this candidate: {entry.recommendation}",
                    f"- Gaps: {self._join(guide.gaps)}",
                    "- Technical questions:",
                    *[f"  - {question}" for question in guide.technical_questions],
                    "- Behavioral questions:",
                    *[f"  - {question}" for question in guide.behavioral_questions],
                    f"- LinkedIn outreach: {entry.linkedin_outreach}",
                ]
            )

        lines.extend(["", "## Search/Scoring Note", f"- Semantic matching status: {vector_store_status}"])
        return "\n".join(lines)

    @staticmethod
    def _join(items: list[str]) -> str:
        return ", ".join(items) if items else "None detected"
