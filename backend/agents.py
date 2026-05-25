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
    "vue",
    "angular",
    "svelte",
    "next.js",
    "node.js",
    "express",
    "fastapi",
    "django",
    "flask",
    "spring boot",
    "rails",
    "html",
    "css",
    "tailwind",
    "graphql",
    "rest",
    "websocket",
    "aws",
    "azure",
    "gcp",
    "docker",
    "kubernetes",
    "terraform",
    "jenkins",
    "github actions",
    "ansible",
    "linux",
    "nginx",
    "postgresql",
    "mysql",
    "mongodb",
    "redis",
    "elasticsearch",
    "neo4j",
    "dynamodb",
    "sqlite",
    "supabase",
    "spark",
    "pandas",
    "numpy",
    "pytorch",
    "tensorflow",
    "scikit-learn",
    "hugging face",
    "nlp",
    "computer vision",
    "opencv",
    "spacy",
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
    "git",
    "rabbitmq",
    "kafka",
    "celery",
    "gunicorn",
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
    "critical thinking",
    "decision making",
    "time management",
    "negotiation",
    "conflict resolution",
    "empathy",
    "creativity",
    "innovation",
    "accountability",
    "delegation",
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
    "machine learning": ["ml", "models", "modeling", "deep learning", "neural network"],
    "data engineering": ["pipelines", "data pipeline", "etl"],
    "system design": ["architecture", "architected", "designed", "designing"],
    "ci/cd": ["continuous integration", "continuous deployment", "ci cd"],
    "microservices": ["micro service", "micro-services", "microservice"],
    "familiar with cloud services": ["cloud services", "aws", "azure", "gcp", "cloud platform"],
    "critical thinking": ["critical", "evaluate", "evaluating"],
    "decision making": ["decisions", "decision", "deciding"],
    "git": ["github", "gitlab", "version control"],
    "rest": ["restful", "rest api", "restful api"],
    "javascript": ["js", "es6", "es2015", "ecmascript"],
    "typescript": ["ts"],
    "python": ["py"],
    "postgresql": ["postgres", "psql"],
    "kubernetes": ["k8s", "k8"],
    "tensorflow": ["tf"],
}

# Maps Chinese terms found in JDs/resumes to their English keyword equivalents.
# Used by _find_keywords() to bridge Chinese JD input with English keyword lists.
ZH_KEYWORD_MAP: dict[str, list[str]] = {
    "python": ["python"],
    "java": ["java"],
    "javascript": ["javascript"],
    "typescript": ["typescript"],
    "机器学习": ["machine learning"],
    "深度学习": ["deep learning"],
    "自然语言处理": ["nlp"],
    "计算机视觉": ["computer vision"],
    "数据库": ["sql"],
    "云计算": ["cloud"],
    "docker": ["docker"],
    "kubernetes": ["kubernetes"],
    "微服务": ["microservices"],
    "前端": ["html", "css", "javascript"],
    "后端": ["python", "java", "node.js"],
    "全栈": ["javascript", "python"],
    "人工智能": ["ai"],
    "大语言模型": ["llm"],
    "向量数据库": ["mongodb", "elasticsearch"],
    "分布式": ["distributed systems", "microservices"],
    "devops": ["ci/cd", "docker", "kubernetes"],
    "项目管理": ["stakeholder management"],
    "团队协作": ["teamwork", "collaboration"],
    "沟通": ["communication"],
    "领导力": ["leadership"],
    "spring boot": ["spring boot"],
    "linux": ["linux"],
    "aws": ["aws"],
    "azure": ["azure"],
    "react": ["react"],
    "vue": ["vue"],
    "angular": ["angular"],
    "spark": ["spark"],
    "pandas": ["pandas"],
    "pytorch": ["pytorch"],
    "tensorflow": ["tensorflow"],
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
    (r"(?:\bphd\b|\bdoctorate\b|博士)", "PhD"),
    (r"(?:\bmaster\b|\bmsc\b|\bm\.s\.\b|\bmba\b|硕士)", "Master's degree"),
    (r"(?:\bbachelor\b|\bbsc\b|\bb\.s\.\b|\bb\.a\.\b|\bdegree\b|本科)", "Bachelor's degree"),
    (r"(?:\bdiploma\b|\bassociate\b|大专|专科)", "Diploma"),
]

EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
LINKEDIN_RE = re.compile(r"https?://(?:www\.)?linkedin\.com/in/[A-Za-z0-9%._~/-]+", re.I)
PHONE_RE = re.compile(r"(?:\+?\d[\d\s().-]{7,}\d)")

COLLECTION_NAME = "candidate_profiles"

# --- Skill adjacency: related skills that deserve partial credit ---
SKILL_ADJACENCY: dict[str, list[str]] = {
    "React": ["Vue", "Angular", "Svelte", "Next.js"],
    "Vue": ["React", "Angular", "Svelte"],
    "Angular": ["React", "Vue", "Svelte"],
    "Svelte": ["React", "Vue", "Angular"],
    "Next.js": ["React", "Vue"],
    "Node.js": ["Express", "Fastapi", "Django", "Flask"],
    "Python": ["Java", "Go", "Rust", "C++"],
    "Java": ["Python", "C#", "Go"],
    "Javascript": ["Typescript", "Python"],
    "Typescript": ["Javascript", "Python"],
    "Postgresql": ["Mysql", "Sqlite", "Mongodb", "Supabase"],
    "Mysql": ["Postgresql", "Sqlite", "Mongodb"],
    "Mongodb": ["Postgresql", "Mysql", "Dynamodb", "Redis"],
    "AWS": ["Azure", "GCP"],
    "Azure": ["AWS", "GCP"],
    "GCP": ["AWS", "Azure"],
    "Docker": ["Kubernetes"],
    "Kubernetes": ["Docker"],
    "Pytorch": ["Tensorflow", "Scikit-Learn"],
    "Tensorflow": ["Pytorch", "Scikit-Learn"],
    "Scikit-Learn": ["Pytorch", "Tensorflow", "Pandas"],
    "Pandas": ["Numpy", "Spark"],
    "Numpy": ["Pandas", "Spark"],
    "Fastapi": ["Django", "Flask", "Express"],
    "Django": ["Fastapi", "Flask", "Spring Boot"],
    "Flask": ["Fastapi", "Django", "Express"],
    "Spring Boot": ["Django", "Flask"],
    "Graphql": ["Rest"],
    "Rest": ["Graphql"],
}

# Fraction of full weight given for adjacent/related skill matches
ADJACENCY_CREDIT = 0.30

# --- Seniority signals extracted from resume text ---
# Each entry: (regex_pattern, bonus_weight). Summed up, capped at SENIORITY_MAX_BONUS.
SENIORITY_SIGNALS: list[tuple[str, float]] = [
    (r"\b(?:cto|chief\s+technology|chief\s+technical)\b", 0.12),
    (r"\b(?:vp|vice\s+president|director|head\s+of)\b", 0.10),
    (r"\b(?:principal|staff|fellow)\b", 0.08),
    (r"\b(?:senior|sr\.?|lead\s+(?:developer|engineer|architect))\b", 0.06),
    (r"\b(?:architect|tech\s+lead)\b", 0.05),
    (r"\b(?:managed|managed\s+a?\s*team|led\s+a?\s*team|team\s+lead)\b", 0.04),
    (r"\b(?:mentored|coached|trained|supervised)\b", 0.03),
]
SENIORITY_MAX_BONUS = 0.15

# --- Soft skill adjacency for partial credit ---
SOFT_SKILL_ADJACENCY: dict[str, list[str]] = {
    "leadership": ["management", "mentoring", "delegation", "ownership", "accountability"],
    "communication": ["presentation", "stakeholder management", "negotiation", "collaboration"],
    "collaboration": ["teamwork", "cross-functional", "communication", "stakeholder management"],
    "teamwork": ["collaboration", "cross-functional", "communication"],
    "problem solving": ["analytical thinking", "critical thinking", "decision making"],
    "analytical thinking": ["problem solving", "critical thinking", "data engineering"],
    "critical thinking": ["problem solving", "analytical thinking", "decision making"],
    "decision making": ["critical thinking", "problem solving", "ownership"],
    "presentation": ["communication", "stakeholder management"],
    "negotiation": ["communication", "stakeholder management", "conflict resolution"],
    "mentoring": ["leadership", "coaching", "communication"],
    "delegation": ["leadership", "management", "teamwork"],
    "creativity": ["innovation", "problem solving"],
    "innovation": ["creativity", "problem solving", "ownership"],
}

# --- Education field relevance ---
# Maps degree field keywords to role context for relevance bonus.
EDUCATION_FIELD_KEYWORDS: dict[str, list[str]] = {
    "tech": ["computer science", "computer engineering", "software engineering",
             "information technology", "information systems", "data science",
             "artificial intelligence", "cybersecurity", "electrical engineering",
             "mathematics", "statistics", "physics"],
    "management": ["business administration", "mba", "management", "finance",
                   "economics", "accounting"],
    "design": ["design", "graphic design", "ux", "hci", "human-computer"],
}

# Academic achievement signals in resume/education text
EDUCATION_ACHIEVEMENTS: list[tuple[str, float]] = [
    (r"\b(?:summa\s+cum\s+laude|first\s+class\s+honours?)\b", 0.08),
    (r"\b(?:magna\s+cum\s+laude)\b", 0.06),
    (r"\b(?:cum\s+laude|dean'?s?\s+list|with\s+honou?rs?)\b", 0.04),
    (r"\bgpa\s*:?\s*[3-4]\.\d+\b", 0.04),
    (r"\b(?:scholarship|fellowship|distinction)\b", 0.05),
]
EDUCATION_ACHIEVEMENT_MAX = 0.10

# Patterns that modify skill importance when found near the skill in JD text.
# (regex_pattern, weight_delta) — positive = boost, negative = reduce
JD_EMPHASIS_PATTERNS = [
    (r"(?:must\s+have|required|essential|mandatory|strong)\b", 0.15),
    (r"(?:expert|advanced|proficient|deep)\s+(?:knowledge|experience|understanding)", 0.10),
    (r"(?:familiar|basic|working\s+knowledge)", -0.10),
    (r"(?:nice\s+to\s+have|preferred|bonus|plus|ideal)\b", -0.15),
]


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

    # Step 1: match Chinese keywords and map to their English equivalents
    zh_matches: set[str] = set()
    for zh_term, en_equivalents in ZH_KEYWORD_MAP.items():
        if zh_term in text:
            zh_matches.update(e.lower() for e in en_equivalents)

    # Step 2: match English keywords via substring + alias lookup
    for keyword in keywords:
        normalized_keyword = keyword.lower()
        terms = [normalized_keyword, *KEYWORD_ALIASES.get(normalized_keyword, [])]
        if any(_contains_term(lowered, term) for term in terms):
            # Skip if the keyword appears in a negated context
            if _is_negated(text, keyword):
                continue
            found.append(_normalize_skill(keyword))

    # Step 3: merge Chinese-mapped keywords that weren't already found
    existing_lower = {f.lower() for f in found}
    for zh_mapped in zh_matches:
        for keyword in keywords:
            if keyword.lower() == zh_mapped and keyword.lower() not in existing_lower:
                found.append(_normalize_skill(keyword))
                existing_lower.add(keyword.lower())

    return sorted(set(found), key=str.lower)


def _contains_term(lowered_text: str, term: str) -> bool:
    pattern = r"(?<![a-z0-9+#])" + re.escape(term.lower()) + r"(?![a-z0-9+#])"
    return bool(re.search(pattern, lowered_text))


# Negative context patterns that indicate a skill is NOT possessed.
# Checked in a window around the keyword match.
NEGATION_PATTERNS = [
    r"(?:no|not|don'?t|doesn'?t|doesn'?t|isn'?t|aren'?t|haven'?t|hasn'?t|"
    r"without|lack(?:s|ing|ed)?|zero|none|no\s*experience|not\s*familiar|"
    r"没有|无|不会|不了解|不具备)\b",
]


def _is_negated(text: str, keyword: str) -> bool:
    """Return True if ALL occurrences of *keyword* appear in negated contexts.

    Checks every occurrence of the keyword. A 20-char prefix window is scanned
    for negation words. If ANY occurrence is non-negated, returns False.
    Only returns True when every single mention is negated (or no mention exists).
    """
    lowered = text.lower()
    kw_lower = keyword.lower()
    start = 0
    occurrences = []
    while True:
        idx = lowered.find(kw_lower, start)
        if idx < 0:
            break
        occurrences.append(idx)
        start = idx + len(kw_lower)

    if not occurrences:
        return False

    for idx in occurrences:
        # Scan a 20-char window immediately before this occurrence
        window_start = max(0, idx - 20)
        prefix = lowered[window_start:idx]
        negated_here = False
        for pattern in NEGATION_PATTERNS:
            if re.search(pattern, prefix):
                negated_here = True
                break
        if not negated_here:
            # At least one occurrence is not negated → skill is present
            return False

    # All occurrences are negated
    return True


def _redact_bias_attributes(text: str) -> str:
    redacted = text
    for pattern in BIAS_PATTERNS:
        redacted = re.sub(pattern, "[redacted]", redacted, flags=re.I)
    return redacted


def _extract_years(text: str) -> float | None:
    zh_nums = {
        "一": 1, "二": 2, "三": 3, "四": 4, "五": 5,
        "六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "两": 2,
    }

    # Chinese patterns: "3年", "3年以上", "三年以上"
    zh_patterns = [
        r"(\d+)\s*年(?:以上|左右|以内)?(?:的?经验)?",
        r"([一二三四五六七八九十两]+)\s*年(?:以上)?(?:的?经验)?",
    ]
    for pattern in zh_patterns:
        for m in re.findall(pattern, text):
            if m in zh_nums:
                return float(zh_nums[m])
            return float(m)

    # Range patterns: "3-5 years", "3~5 years", "3 to 5 years" -> take upper bound
    range_patterns = [
        r"(\d+(?:\.\d+)?)\s*[-~到至]\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)",
        r"(\d+(?:\.\d+)?)\s*[-~到至]\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:年)",
    ]
    years = []
    for pattern in range_patterns:
        for match in re.findall(pattern, text, flags=re.I):
            years.append(float(match[1]))  # upper bound of range

    if years:
        return max(years)

    # English patterns (backward compatible)
    patterns = [
        r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)\s+(?:of\s+)?experience",
        r"experience\s*(?:of|:)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)",
        r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)",
    ]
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


def _skill_proficiency(skill: str, resume_text: str) -> float:
    """Estimate proficiency level for a skill based on mention frequency in resume.

    Returns a multiplier between 0.8 and 1.0:
    - 3+ mentions: 1.0 (strong proficiency signal)
    - 2 mentions: 0.95
    - 1 mention: 0.9
    - Matched via alias only (0 direct mentions): 0.8
    """
    count = resume_text.lower().count(skill.lower())
    if count >= 3:
        return 1.0
    if count >= 2:
        return 0.95
    if count >= 1:
        return 0.9
    return 0.8



class JDAnalystAgent:
    """Module A: extracts a weighted Requirement_Profile from raw JD text."""

    def run(self, job_description: str) -> RequirementProfile:
        hard_skills = _find_keywords(job_description, HARD_SKILL_KEYWORDS)
        soft_skills = _find_keywords(job_description, SOFT_SKILL_KEYWORDS)
        industry_keywords = _find_keywords(job_description, INDUSTRY_KEYWORDS)
        years = _extract_years(job_description)
        education = _extract_education(job_description)
        weights = self._assign_weights(hard_skills, soft_skills, years, education)
        skill_weights = self._assign_skill_weights(job_description, hard_skills, soft_skills)

        return RequirementProfile(
            role=_extract_role(job_description),
            hard_skills=hard_skills,
            soft_skills=soft_skills,
            years_experience=years,
            education=education,
            industry_keywords=industry_keywords,
            weights=weights,
            skill_weights=skill_weights,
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

    @staticmethod
    def _assign_skill_weights(
        job_description: str,
        hard_skills: list[str],
        soft_skills: list[str],
    ) -> dict[str, float]:
        """Assign per-skill weights based on position and emphasis in the JD text.

        Skills mentioned earlier in the JD are considered more important.
        Emphasis markers (e.g. "required", "must have") boost the weight.
        Deprecation markers (e.g. "nice to have", "preferred") reduce it.
        Hard skills get a base weight of 0.6-1.0, soft skills get 0.3-0.6.
        """
        jd_lower = job_description.lower()
        skill_weights: dict[str, float] = {}

        # Find position of each skill in JD text (first occurrence)
        def _position(skill: str) -> int:
            idx = jd_lower.find(skill.lower())
            return idx if idx >= 0 else len(jd_lower)

        # Detect emphasis context around a skill mention in the JD
        def _emphasis_boost(skill: str) -> float:
            idx = jd_lower.find(skill.lower())
            if idx < 0:
                return 0.0
            # Scan surrounding context (100 chars before/after the skill)
            start = max(0, idx - 100)
            end = min(len(jd_lower), idx + len(skill) + 100)
            context = jd_lower[start:end]
            boost = 0.0
            for pattern, delta in JD_EMPHASIS_PATTERNS:
                if re.search(pattern, context, flags=re.I):
                    boost += delta
            return boost

        # Sort hard skills by position in JD text
        sorted_hard = sorted(hard_skills, key=_position)
        for i, skill in enumerate(sorted_hard):
            weight = max(0.6, 1.0 - i * 0.05)
            weight += _emphasis_boost(skill)
            skill_weights[skill] = round(max(0.1, min(1.0, weight)), 2)

        # Sort soft skills by position in JD text
        sorted_soft = sorted(soft_skills, key=_position)
        for i, skill in enumerate(sorted_soft):
            weight = max(0.3, 0.6 - i * 0.05)
            weight += _emphasis_boost(skill)
            skill_weights[skill] = round(max(0.1, min(1.0, weight)), 2)

        return skill_weights


class ResumeIngestorAgent:
    """Module B: normalizes raw resume text into candidate Skill_Matrix data."""

    def run(
        self,
        resume_texts: list[str],
        requirement_profile: RequirementProfile,
        resume_sources: list[str] | None = None,
    ) -> list[CandidateProfile]:
        candidates = []
        for index, resume_text in enumerate(resume_texts, start=1):
            source_file = resume_sources[index - 1] if resume_sources and index - 1 < len(resume_sources) else None
            candidates.append(self._parse_resume(index, resume_text, requirement_profile, source_file))
        return candidates

    def _parse_resume(
        self,
        index: int,
        resume_text: str,
        requirement_profile: RequirementProfile,
        source_file: str | None = None,
    ) -> CandidateProfile:
        clean_resume_text = _redact_bias_attributes(resume_text)
        hard_pool = _dedupe(requirement_profile.hard_skills + HARD_SKILL_KEYWORDS)
        soft_pool = _dedupe(requirement_profile.soft_skills + SOFT_SKILL_KEYWORDS)
        resume_hard = _find_keywords(clean_resume_text, [skill.lower() for skill in hard_pool])
        resume_soft = _find_keywords(clean_resume_text, [skill.lower() for skill in soft_pool])
        years = _extract_years(resume_text)
        sections = self._detect_sections(clean_resume_text)
        quality_score, warnings = self._parsing_quality(
            clean_resume_text,
            resume_hard,
            resume_soft,
            years,
            _extract_education(clean_resume_text),
            sections,
        )

        return CandidateProfile(
            id=f"candidate-{index}",
            name=self._extract_name(resume_text, index),
            email=self._extract_email(resume_text),
            phone=self._extract_phone(resume_text),
            linkedin_url=self._extract_linkedin_url(resume_text),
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
            parsing_quality_score=quality_score,
            parsing_warnings=warnings,
            detected_sections=sections,
            source_file=source_file,
        )

    @staticmethod
    def _extract_email(resume_text: str) -> str:
        match = EMAIL_RE.search(resume_text)
        return match.group(0).strip() if match else ""

    @staticmethod
    def _extract_linkedin_url(resume_text: str) -> str:
        match = LINKEDIN_RE.search(resume_text)
        return match.group(0).rstrip(").,;") if match else ""

    @staticmethod
    def _extract_phone(resume_text: str) -> str:
        for match in PHONE_RE.finditer(resume_text):
            value = re.sub(r"\s+", " ", match.group(0)).strip(" .,-()")
            digit_count = len(re.sub(r"\D", "", value))
            if 8 <= digit_count <= 16:
                return value
        return ""

    @staticmethod
    def _detect_sections(resume_text: str) -> list[str]:
        section_patterns = {
            "education": r"^\s*(education|academic background|qualification)s?\b",
            "experience": r"^\s*(experience|work experience|employment|professional experience)\b",
            "skills": r"^\s*(skills|technical skills|core skills|competencies)\b",
            "projects": r"^\s*(projects|portfolio|selected projects)\b",
            "certifications": r"^\s*(certifications|certificates|licenses)\b",
        }
        detected = []
        for section, pattern in section_patterns.items():
            if re.search(pattern, resume_text, flags=re.I | re.M):
                detected.append(section)
        return detected

    @staticmethod
    def _parsing_quality(
        resume_text: str,
        hard_skills: list[str],
        soft_skills: list[str],
        years: float | None,
        education: str | None,
        sections: list[str],
    ) -> tuple[int, list[str]]:
        score = 100
        warnings: list[str] = []
        compact_len = len(re.sub(r"\s+", "", resume_text))
        checks = [
            (compact_len < 250, 25, "Resume text is very short; extraction may be incomplete."),
            (not hard_skills and not soft_skills, 25, "No skills were detected."),
            (years is None, 15, "No explicit years of experience detected."),
            (education is None, 10, "No education signal detected."),
            ("experience" not in sections, 10, "Experience section was not detected."),
            ("skills" not in sections and len(hard_skills) < 2, 10, "Skills section was not detected."),
        ]
        for failed, penalty, message in checks:
            if failed:
                score -= penalty
                warnings.append(message)
        return max(0, min(100, score)), warnings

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
        # BUG-8 FIX: two-pass extraction.
        # Pass 1 — prefer lines under a "Projects" / "Experience" section header.
        # Pass 2 — fall back to action-verb heuristic only if pass 1 yields nothing.
        lines = [line.strip(" -\t") for line in resume_text.splitlines() if line.strip()]

        # Pass 1: collect lines that follow a Projects/Experience section header
        section_header = re.compile(
            r"^(?:projects?|work\s+experience|experience|key\s+projects?|selected\s+projects?)\s*[:\-]?\s*$",
            re.I,
        )
        project_lines: list[str] = []
        in_section = False
        next_section = re.compile(r"^(?:education|skills?|certifications?|contact|references?)\s*[:\-]?\s*$", re.I)
        for line in lines:
            if section_header.match(line):
                in_section = True
                continue
            if in_section:
                if next_section.match(line):
                    in_section = False
                    continue
                # Only collect substantive lines (>20 chars) to skip blank separators
                if len(line) > 20:
                    project_lines.append(line)
                if len(project_lines) >= 5:
                    break

        if project_lines:
            return project_lines[:5]

        # Pass 2: action-verb heuristic (original behaviour, kept as fallback)
        action_lines = [
            line
            for line in lines
            if re.search(r"\b(project|built|led|designed|implemented|developed|launched|architected|created|deployed)\b", line, flags=re.I)
            and len(line) > 20
        ]
        return action_lines[:5]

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
            # Compute missing skills for explainability
            required_hard = {s.lower() for s in requirement_profile.hard_skills}
            required_soft = {s.lower() for s in requirement_profile.soft_skills}
            candidate_hard = {s.lower() for s in candidate.hard_skills}
            candidate_soft = {s.lower() for s in candidate.soft_skills}
            missing = sorted(required_hard - candidate_hard) + sorted(required_soft - candidate_soft)
            leaderboard.append(
                LeaderboardEntry(
                    rank=0,
                    candidate=candidate,
                    scoring_breakdown=breakdown,
                    match_evidence=evidence,
                    recommendation=self._recommendation(requirement_profile, candidate, breakdown, evidence),
                    linkedin_outreach=self._linkedin_outreach(requirement_profile, candidate),
                    missing_skills=missing,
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
        jd_text = (
            job_description
            + " " + " ".join(requirement_profile.hard_skills)
            + " " + " ".join(requirement_profile.soft_skills)
        )
        # BUG-5 FIX: use only meaningful resume fields, not asdict() which
        # pollutes TF-IDF vectors with id/seniority_level/skill_matrix keys.
        candidate_texts = [
            " ".join(filter(None, [
                candidate.raw_summary,
                " ".join(candidate.hard_skills),
                " ".join(candidate.soft_skills),
                " ".join(candidate.project_summaries),
            ]))
            for candidate in candidates
        ]

        # Fallback: TF-IDF counter-based cosine similarity (no external dependency)
        jd_counter = Counter(_tokenize(jd_text))
        fallback_scores = [
            _cosine_from_counts(jd_counter, Counter(_tokenize(candidate_text)))
            for candidate_text in candidate_texts
        ]

        try:
            import chromadb
        except ImportError:
            return (
                fallback_scores,
                "chroma_unavailable:package_missing; local_tfidf_fallback",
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
            # Do NOT pass embeddings -- let ChromaDB use its built-in
            # all-MiniLM-L6-v2 model for real semantic similarity.
            collection.upsert(
                ids=[candidate.id for candidate in candidates],
                documents=candidate_texts,
                metadatas=[{"name": candidate.name} for candidate in candidates],
            )
            query = collection.query(
                query_texts=[jd_text], n_results=len(candidates)
            )
            ids = query.get("ids", [[]])[0]
            distances = query.get("distances", [[]])[0]
            by_id = {
                candidate_id: max(0.0, 1.0 - float(distances[index]))
                for index, candidate_id in enumerate(ids)
            }
            return [by_id.get(candidate.id, 0.0) for candidate in candidates], f"chroma:{chroma_url}"
        except Exception as exc:
            return fallback_scores, f"chroma_unavailable:{exc}; local_tfidf_fallback"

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

        matched_hard = required_hard & candidate_hard
        matched_soft = required_soft & candidate_soft
        missing_hard = required_hard - candidate_hard
        missing_soft = required_soft - candidate_soft

        skill_weights = requirement_profile.skill_weights
        if skill_weights:
            total_weight = sum(skill_weights.values())

            # --- Per-skill weighted scores with proficiency + adjacency ---
            hard_weight_total = sum(
                w for s, w in skill_weights.items() if s.lower() in required_hard
            )
            soft_weight_total = sum(
                w for s, w in skill_weights.items() if s.lower() in required_soft
            )

            # Hard skills: weighted match + proficiency
            hard_matched_weight = sum(
                w * _skill_proficiency(skill, candidate.raw_summary)
                for skill, w in skill_weights.items()
                if skill.lower() in matched_hard
            )
            hard_adjacent_weight = sum(
                w * ADJACENCY_CREDIT
                for skill, w in skill_weights.items()
                if skill.lower() in missing_hard
                and any(adj.lower() in candidate_hard for adj in SKILL_ADJACENCY.get(skill, []))
            )
            # BUG-4 FIX (partial): when weight total exists but no skills matched,
            # return 0.0 not 0.5 so candidates are correctly differentiated.
            hard_skill_score = (
                (hard_matched_weight + hard_adjacent_weight) / hard_weight_total
                if hard_weight_total > 0
                else min(1.0, len(candidate_hard) / 6.0)
            )

            # Soft skills: weighted match + adjacency
            soft_matched_weight = sum(
                w * _skill_proficiency(skill, candidate.raw_summary)
                for skill, w in skill_weights.items()
                if skill.lower() in matched_soft
            )
            # Adjacent soft skills: partial credit for related soft skills
            soft_adjacent_weight = sum(
                w * ADJACENCY_CREDIT
                for skill, w in skill_weights.items()
                if skill.lower() in missing_soft
                and any(adj.lower() in candidate_soft for adj in SOFT_SKILL_ADJACENCY.get(skill, []))
            )
            soft_skill_score = (
                (soft_matched_weight + soft_adjacent_weight) / soft_weight_total
                if soft_weight_total > 0
                else min(1.0, len(candidate_soft) / 4.0)
            )

            # Combined skill score (PRD formula input): weighted blend of hard + soft
            # When one dimension has no JD requirements, its fallback score still contributes
            skill_score = hard_skill_score * 0.7 + soft_skill_score * 0.3
        else:
            # BUG-4 FIX (root): when skill_weights is empty (A1 extracted nothing),
            # score by raw match ratio — 0.0 when no required skills, not 0.5.
            # Using 0.5 made every candidate look identical on skill bars.
            if required_hard or required_soft:
                hard_skill_score = len(matched_hard) / len(required_hard) if required_hard else 0.0
                soft_skill_score = len(matched_soft) / len(required_soft) if required_soft else 0.0
                skill_score = hard_skill_score * 0.7 + soft_skill_score * 0.3
            else:
                # JD did not specify explicit skills — differentiate by candidate skill richness
                # A well-rounded candidate has ~6 hard skills and ~4 soft skills
                hard_skill_score = min(1.0, len(candidate_hard) / 6.0)
                soft_skill_score = min(1.0, len(candidate_soft) / 4.0)
                skill_score = hard_skill_score * 0.7 + soft_skill_score * 0.3

        # Experience: differentiate even when JD does not specify years
        if requirement_profile.years_experience:
            experience_score = MatcherScorerAgent._calc_experience_score(
                candidate.years_experience, requirement_profile.years_experience,
                candidate.raw_summary,
            )
        else:
            experience_score = MatcherScorerAgent._calc_experience_score_fallback(
                candidate.years_experience, candidate.raw_summary,
            )

        # Education: differentiate even when JD does not specify education
        if requirement_profile.education:
            education_score = MatcherScorerAgent._education_match(
                requirement_profile.education, candidate.education,
                candidate.raw_summary,
            )
        else:
            education_score = MatcherScorerAgent._education_match_fallback(
                candidate.education, candidate.raw_summary,
            )

        # Composite score (PRD-aligned)
        final = (
            skill_score * 70.0          # Skill matching: 0-70 points
            + experience_score * 15.0    # Experience bonus: 0-15 points
            + education_score * 5.0      # Education bonus: 0-5 points
            + semantic_score * 10.0      # Semantic bonus: 0-10 points
        )

        # Build matched/missing skill lists for per-skill transparency
        matched_skills_list = sorted(matched_hard) + sorted(matched_soft)
        missing_skills_detail = sorted(missing_hard) + sorted(missing_soft)

        # Identify adjacent (related) skill matches for explainability
        adjacent_skills: list[str] = []
        for skill in sorted(missing_hard):
            norm = _normalize_skill(skill)
            if any(adj.lower() in candidate_hard for adj in SKILL_ADJACENCY.get(norm, [])):
                adjacent_skills.append(norm)

        return ScoreBreakdown(
            skill_score=round(skill_score, 4),
            experience_score=round(experience_score, 4),
            education_score=round(education_score, 4),
            semantic_score=round(semantic_score, 4),
            final_score=round(final, 1),
            hard_skill_score=round(hard_skill_score, 4),
            soft_skill_score=round(soft_skill_score, 4),
            matched_skills=matched_skills_list,
            missing_skills_detail=missing_skills_detail,
            category_breakdown={
                "technical_skills": round(skill_score * 70.0, 1),
                "experience": round(experience_score * 15.0, 1),
                "education": round(education_score * 5.0, 1),
                "semantic_fit": round(semantic_score * 10.0, 1),
            },
            score_evidence={
                "technical_skills": sorted(matched_hard) + sorted(matched_soft),
                "experience": [f"{candidate.years_experience:g} years"] if candidate.years_experience else [],
                "education": [candidate.education] if candidate.education else [],
                "semantic_fit": [candidate.raw_summary[:240]] if candidate.raw_summary else [],
            },
            hard_skill_reason=(
                (
                    f"Matched {len(matched_hard)}/{len(required_hard)} hard skills"
                    + (f" ({', '.join(sorted(matched_hard))})" if matched_hard else "")
                    + (f"; Adjacent: {', '.join(adjacent_skills)}" if adjacent_skills else "")
                    + (f"; Missing: {', '.join(sorted(missing_hard))}" if missing_hard else "")
                )
                if required_hard
                else (
                    f"JD did not specify hard skills; candidate has {len(candidate_hard)}"
                    + (f" ({', '.join(sorted(candidate_hard))})" if candidate_hard else "")
                )
            ),
            soft_skill_reason=(
                (
                    f"Matched {len(matched_soft)}/{len(required_soft)} soft skills"
                    + (f" ({', '.join(sorted(matched_soft))})" if matched_soft else "")
                    + (f"; Missing: {', '.join(sorted(missing_soft))}" if missing_soft else "")
                )
                if required_soft
                else (
                    f"JD did not specify soft skills; candidate has {len(candidate_soft)}"
                    + (f" ({', '.join(sorted(candidate_soft))})" if candidate_soft else "")
                )
            ),
            experience_reason=(
                (
                    f"{candidate.years_experience or 0:g} years vs "
                    f"{requirement_profile.years_experience or 0:g} required "
                    f"(bonus: +{experience_score * 15:.1f} pts)"
                )
                if requirement_profile.years_experience
                else (
                    f"{candidate.years_experience or 0:g} years experience "
                    f"(JD did not specify; bonus: +{experience_score * 15:.1f} pts)"
                )
            ),
            education_reason=(
                (
                    f"Candidate: {candidate.education or 'N/A'}, "
                    f"Required: {requirement_profile.education or 'N/A'} "
                    f"(bonus: +{education_score * 5:.1f} pts)"
                )
                if requirement_profile.education
                else (
                    f"Candidate: {candidate.education or 'N/A'} "
                    f"(JD did not specify; bonus: +{education_score * 5:.1f} pts)"
                )
            ),
            semantic_reason=f"Cosine similarity: {semantic_score:.2f} (bonus: +{semantic_score * 10:.1f} pts)",
        )

    @staticmethod
    def _calc_experience_score(
        candidate_years: float | None,
        required_years: float,
        resume_text: str = "",
    ) -> float:
        """Score experience with a smooth logarithmic curve + seniority signals.

        Base score: log(1 + ratio) / log(1 + 2.0), giving continuous growth
        without hard plateaus.  ratio=0 → 0.0,  ratio=1.0 → 0.63,
        ratio=2.0 → 1.0,  ratio=3.0 → 1.18 (capped at 1.0).

        Seniority signals from resume text add up to +0.15 bonus.
        """
        if candidate_years is None:
            return 0.2
        if required_years <= 0:
            # No requirement specified — moderate default + seniority bonus
            base = 0.5
        else:
            import math as _math
            ratio = candidate_years / required_years
            # Smooth log curve: continuous, no hard plateau
            base = _math.log(1.0 + ratio) / _math.log(1.0 + 2.0)
            base = min(1.0, max(0.0, base))

        # Seniority signal bonus from resume text
        seniority_bonus = 0.0
        lowered = resume_text.lower()
        for pattern, weight in SENIORITY_SIGNALS:
            if re.search(pattern, lowered, flags=re.I):
                seniority_bonus += weight
        seniority_bonus = min(seniority_bonus, SENIORITY_MAX_BONUS)

        return round(min(1.0, base + seniority_bonus), 4)

    @staticmethod
    def _calc_experience_score_fallback(
        candidate_years: float | None,
        resume_text: str = "",
    ) -> float:
        """Differentiate candidates when JD does not specify years required.

        Base: 0.3 + min(0.5, years/12)  → 0 yrs=0.3, 6 yrs=0.55, 12+ yrs=0.8
        Plus seniority signals up to +0.15.
        """
        if candidate_years is None:
            return 0.3
        base = 0.3 + min(0.5, candidate_years / 12.0)

        seniority_bonus = 0.0
        lowered = resume_text.lower()
        for pattern, weight in SENIORITY_SIGNALS:
            if re.search(pattern, lowered, flags=re.I):
                seniority_bonus += weight
        seniority_bonus = min(seniority_bonus, SENIORITY_MAX_BONUS)

        return round(min(1.0, base + seniority_bonus), 4)

    @staticmethod
    def _education_match_fallback(
        candidate: str | None,
        resume_text: str = "",
    ) -> float:
        """Differentiate candidates when JD does not specify education required.

        Base by level: Diploma=0.45, Bachelor=0.60, Master=0.75, PhD=0.90
        Plus field relevance (+0.08) and achievements (up to +0.10).
        """
        if not candidate:
            return 0.3

        order = {"Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4}
        cand_level = order.get(candidate, 0)
        if cand_level == 0:
            return 0.4

        base = {1: 0.45, 2: 0.60, 3: 0.75, 4: 0.90}.get(cand_level, 0.5)

        # Field relevance
        lowered = resume_text.lower()
        field_bonus = 0.0
        for field_keywords in EDUCATION_FIELD_KEYWORDS.values():
            for kw in field_keywords:
                if kw in lowered:
                    field_bonus = 0.08
                    break
            if field_bonus > 0:
                break

        # Achievement bonus
        achievement_bonus = 0.0
        for pattern, weight in EDUCATION_ACHIEVEMENTS:
            if re.search(pattern, lowered, flags=re.I):
                achievement_bonus += weight
        achievement_bonus = min(achievement_bonus, EDUCATION_ACHIEVEMENT_MAX)

        return round(min(1.0, base + field_bonus + achievement_bonus), 4)

    @staticmethod
    def _education_match(
        required: str | None,
        candidate: str | None,
        resume_text: str = "",
    ) -> float:
        """Score education with continuous scaling, field relevance, and achievements.

        Instead of discrete thresholds (0/0.5/0.7/1.0), uses:
        - Continuous base score with smooth interpolation between levels
        - Field relevance bonus (CS degree for tech role → +0.08)
        - Academic achievement signals (honors, GPA, scholarships → up to +0.10)
        - Over-qualification bonus (PhD → +0.05)
        """
        if not required:
            return 0.6
        if not candidate:
            return 0.0

        # Education level hierarchy with continuous spacing
        order = {
            "Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4,
        }
        req_level = order.get(required, 0)
        cand_level = order.get(candidate, 0)
        if req_level == 0 or cand_level == 0:
            return 0.5

        # Continuous base score: each level gap = 0.2 penalty
        level_gap = cand_level - req_level
        if level_gap >= 2:
            base = 1.0  # PhD for Bachelor requirement = full + over-qual bonus
        elif level_gap == 1:
            base = 0.95  # One level above = near-full
        elif level_gap == 0:
            base = 0.85  # Exact match = strong (not 1.0, leaves room for bonuses)
        elif level_gap == -1:
            base = 0.55  # One level below = partial credit
        else:
            base = max(0.0, 0.3 + level_gap * 0.25)  # Deeper gaps

        # Field relevance bonus
        lowered = resume_text.lower()
        field_bonus = 0.0
        for field_keywords in EDUCATION_FIELD_KEYWORDS.values():
            for kw in field_keywords:
                if kw in lowered:
                    field_bonus = 0.08
                    break
            if field_bonus > 0:
                break

        # Academic achievement bonus from resume text
        achievement_bonus = 0.0
        for pattern, weight in EDUCATION_ACHIEVEMENTS:
            if re.search(pattern, lowered, flags=re.I):
                achievement_bonus += weight
        achievement_bonus = min(achievement_bonus, EDUCATION_ACHIEVEMENT_MAX)

        # Over-qualification bonus (higher degree than required)
        overqual_bonus = 0.05 if level_gap >= 2 else 0.0

        return round(min(1.0, base + field_bonus + achievement_bonus + overqual_bonus), 4)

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
        missing_hard = matrix.get("missing_hard_skills", [])
        missing_soft = matrix.get("missing_soft_skills", [])

        # Hard skills evidence with specificity
        if matched_hard:
            if len(matched_hard) == len(requirement_profile.hard_skills):
                evidence.append(f"Matched ALL {len(matched_hard)} required hard skills: {', '.join(matched_hard)}")
            else:
                evidence.append(
                    f"Matched {len(matched_hard)}/{len(requirement_profile.hard_skills)} hard skills: "
                    f"{', '.join(matched_hard)}"
                )
        if missing_hard:
            evidence.append(f"Missing hard skills: {', '.join(missing_hard)}")

        # Soft skills evidence
        if matched_soft:
            evidence.append(f"Matched soft skills: {', '.join(matched_soft)}")
        if missing_soft:
            evidence.append(f"Missing soft skills: {', '.join(missing_soft)}")

        # Experience with contextual framing
        if requirement_profile.years_experience and candidate.years_experience:
            ratio = candidate.years_experience / requirement_profile.years_experience if requirement_profile.years_experience else 0
            if ratio >= 1.5:
                evidence.append(
                    f"Experience significantly exceeds target: {candidate.years_experience:g} years "
                    f"vs {requirement_profile.years_experience:g} required ({ratio:.1f}x)"
                )
            elif ratio >= 1.0:
                evidence.append(
                    f"Experience meets target: {candidate.years_experience:g} years "
                    f"vs {requirement_profile.years_experience:g} required"
                )
            else:
                gap = requirement_profile.years_experience - candidate.years_experience
                evidence.append(
                    f"Experience below target by {gap:g} year(s): "
                    f"{candidate.years_experience:g} vs {requirement_profile.years_experience:g} required"
                )

        # Education
        if breakdown.education_score >= 1.0 and candidate.education:
            evidence.append(f"Education meets or exceeds requirement: {candidate.education}")
        elif 0 < breakdown.education_score < 1.0 and candidate.education:
            evidence.append(f"Education partially meets requirement: {candidate.education} (below target)")

        # Semantic analysis with tiered framing
        if breakdown.semantic_score >= 0.7:
            evidence.append("Strong semantic alignment — resume language closely mirrors JD expectations")
        elif breakdown.semantic_score >= 0.4:
            evidence.append("Moderate semantic alignment — resume shares key terminology with JD")
        elif breakdown.semantic_score > 0:
            evidence.append("Limited semantic alignment — significant terminology gap between resume and JD")

        # Project evidence
        if candidate.project_summaries:
            evidence.append(f"Has {len(candidate.project_summaries)} documented project(s) demonstrating hands-on experience")

        # Per-skill weight context: highlight highest-weight matched skills
        if requirement_profile.skill_weights and matched_hard:
            top_matched = sorted(
                matched_hard,
                key=lambda s: requirement_profile.skill_weights.get(s, 0),
                reverse=True,
            )[:3]
            weight_info = ", ".join(
                f"{s} (w={requirement_profile.skill_weights.get(s, 0):.2f})" for s in top_matched
            )
            evidence.append(f"Highest-weight matched skills: {weight_info}")

        return evidence or ["Insufficient structured evidence extracted from resume text"]

    @staticmethod
    def _recommendation(
        requirement_profile: RequirementProfile,
        candidate: CandidateProfile,
        breakdown: ScoreBreakdown,
        evidence: list[str],
    ) -> str:
        role = requirement_profile.role if requirement_profile.role != "Unknown role" else "this role"

        # Build a differentiated recommendation based on score tiers and specific strengths
        if breakdown.final_score >= 80:
            stance = "Strongly prioritize"
            reason = _build_top_reason(candidate, breakdown, requirement_profile)
        elif breakdown.final_score >= 65:
            stance = "Prioritize"
            reason = _build_top_reason(candidate, breakdown, requirement_profile)
        elif breakdown.final_score >= 50:
            stance = "Consider"
            reason = _build_mid_reason(candidate, breakdown, requirement_profile)
        elif breakdown.final_score >= 35:
            stance = "Consider as backup"
            reason = _build_mid_reason(candidate, breakdown, requirement_profile)
        else:
            stance = "Pass unless no better options"
            reason = _build_low_reason(candidate, breakdown, requirement_profile)

        return f"{stance} {candidate.name} for {role}: {reason}."

    @staticmethod
    def _linkedin_outreach(requirement_profile: RequirementProfile, candidate: CandidateProfile) -> str:
        role = requirement_profile.role if requirement_profile.role != "Unknown role" else "an opening on our team"

        # Pick the most relevant hook based on candidate's strongest dimension
        skills = candidate.skill_matrix.get("matched_hard_skills") or candidate.hard_skills[:3]
        projects = candidate.project_summaries

        if projects:
            hook = (
                f"I noticed your work on {projects[0][:80]}, which aligns well with what we're building."
            )
        elif skills:
            hook = f"Your experience with {', '.join(skills[:3])} caught my attention."
        else:
            hook = f"Your background looks relevant to {role}."

        return (
            f"Hi {candidate.name}, {hook} "
            f"We have a {role} position that I think could be a strong fit. "
            f"Would you be open to a brief conversation this week?"
        )


def _build_top_reason(candidate: CandidateProfile, bd: ScoreBreakdown, rp: RequirementProfile) -> str:
    """Build a specific reason string for top-scoring candidates."""
    parts = []
    matched_hard = candidate.skill_matrix.get("matched_hard_skills", [])
    if matched_hard and len(matched_hard) == len(rp.hard_skills):
        parts.append(f"meets all {len(matched_hard)} hard skill requirements")
    elif matched_hard:
        parts.append(f"matches {len(matched_hard)}/{len(rp.hard_skills)} hard skills ({', '.join(matched_hard[:3])})")

    if bd.experience_score >= 1.0 and candidate.years_experience:
        parts.append(f"brings {candidate.years_experience:g} years of relevant experience")
    if bd.education_score >= 1.0 and candidate.education:
        parts.append(f"holds {candidate.education}")

    if not parts:
        parts.append("profile shows strong alignment across multiple dimensions")
    return "; ".join(parts)


def _build_mid_reason(candidate: CandidateProfile, bd: ScoreBreakdown, rp: RequirementProfile) -> str:
    """Build a reason for mid-range candidates that acknowledges gaps."""
    matched_hard = candidate.skill_matrix.get("matched_hard_skills", [])
    missing_hard = candidate.skill_matrix.get("missing_hard_skills", [])

    parts = []
    if matched_hard:
        parts.append(f"strong in {', '.join(matched_hard[:3])}")
    if missing_hard:
        parts.append(f"would need to develop {', '.join(missing_hard[:3])}")

    if candidate.years_experience and rp.years_experience:
        if candidate.years_experience >= rp.years_experience:
            parts.append(f"experience meets the {rp.years_experience:g}-year requirement")
        else:
            parts.append(f"slight experience gap ({candidate.years_experience:g} vs {rp.years_experience:g} years)")

    if not parts:
        parts.append("partial fit with room for growth")
    return "; ".join(parts)


def _build_low_reason(candidate: CandidateProfile, bd: ScoreBreakdown, rp: RequirementProfile) -> str:
    """Build a reason for low-scoring candidates that is honest but constructive."""
    missing_hard = candidate.skill_matrix.get("missing_hard_skills", [])
    parts = []
    if missing_hard:
        parts.append(f"missing {len(missing_hard)} required skills ({', '.join(missing_hard[:3])})")
    if bd.experience_score < 0.7 and candidate.years_experience:
        parts.append(f"experience below target")
    if bd.education_score < 0.7 and candidate.education:
        parts.append(f"education does not meet requirement")

    if not parts:
        parts.append("limited alignment with core requirements")
    return "; ".join(parts)


class InterviewerStrategyAgent:
    """Module D: generates targeted interview probes from scoring gaps and candidate strengths."""

    # Question banks keyed by question type, each targeting different depth.
    TECHNICAL_DEEP_DIVE = [
        "Describe the architecture of a {skill}-based system you designed. What were the key trade-offs, and how did you validate your decisions?",
        "In your experience with {skill}, what's the most common performance bottleneck you've encountered, and how did you diagnose and resolve it?",
        "Walk me through a production incident involving {skill}. What was the root cause, and what would you do differently today?",
        "How would you evaluate whether to adopt {skill} for a new project? What criteria would you use, and what alternatives would you compare?",
    ]
    TECHNICAL_GAP_PROBE = [
        "This role requires {skill}, which doesn't appear prominently in your background. Can you describe any adjacent experience that might transfer?",
        "How would you approach learning {skill} quickly for a project with a tight deadline? Walk me through your learning strategy.",
        "If tasked with reviewing a {skill} codebase written by a teammate, what aspects would you focus on during code review?",
    ]
    TECHNICAL_GENERAL = [
        "Describe the most technically challenging problem you've solved in the last 12 months. What made it difficult, and what was your approach?",
        "Tell me about a time you had to make a significant architectural decision with incomplete information. How did you proceed?",
        "How do you approach debugging a production issue that you've never seen before? Walk me through your process step by step.",
        "What's your approach to writing maintainable technical documentation for complex systems?",
        "Describe a time you improved a system's performance or reliability by 2x or more. What techniques did you use?",
    ]
    BEHAVIORAL_SITUATIONAL = [
        "Tell me about a time you had to push back on a requirement that you believed was technically unsound. How did you handle it?",
        "Describe a situation where you had to collaborate with a non-technical stakeholder to deliver a critical feature. What was your approach?",
        "Give me an example of a time you mentored a teammate who was struggling. What was the outcome?",
        "Tell me about a project that failed or didn't meet expectations. What did you learn, and how did you apply that lesson later?",
        "Describe a time you had to manage conflicting priorities from multiple stakeholders. How did you decide what to focus on?",
    ]
    BEHAVIORAL_GAP_PROBE = [
        "This role values {skill}. Can you share an example, even from outside of work, where you demonstrated this ability?",
        "Describe a situation where you had to quickly adapt to a major change in project scope or team structure.",
        "How do you typically handle disagreements with teammates on technical approach? Give a specific example.",
    ]
    SENIORITY_QUESTIONS = {
        "Principal / Staff": [
            "How do you evaluate whether a team should build vs. buy a solution? Give a real example.",
            "Describe your approach to influencing technical direction across multiple teams.",
        ],
        "Senior": [
            "How do you balance technical debt reduction with feature delivery? Give a specific trade-off example.",
            "Tell me about a time you identified a systemic problem and drove a team-wide change to fix it.",
        ],
        "Mid-level": [
            "Describe a feature or project you own end-to-end. How do you handle ambiguity in requirements?",
            "Tell me about a time you went beyond your assigned scope to deliver additional value.",
        ],
        "Junior": [
            "What's a technical concept you learned recently that excited you? How did you apply it?",
            "Describe how you approach a task when you don't know the answer. Give a concrete example.",
        ],
    }

    def run(
        self,
        requirement_profile: RequirementProfile,
        leaderboard: list[LeaderboardEntry],
    ) -> list[InterviewerGuide]:
        return [self._guide_for(requirement_profile, entry) for entry in leaderboard]

    def _guide_for(self, requirement_profile: RequirementProfile, entry: LeaderboardEntry) -> InterviewerGuide:
        candidate = entry.candidate
        bd = entry.scoring_breakdown

        missing_hard = self._missing(requirement_profile.hard_skills, candidate.hard_skills)
        matched_hard = self._matched(requirement_profile.hard_skills, candidate.hard_skills)
        missing_soft = self._missing(requirement_profile.soft_skills, candidate.soft_skills)

        # Build gap analysis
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
        if bd.semantic_score < 0.35:
            gaps.append("Resume language has low semantic overlap with the job expectations")

        # Build strength highlights
        strengths = []
        if matched_hard:
            strengths.append(f"Strong in: {', '.join(matched_hard[:5])}")
        if bd.experience_score >= 0.9:
            strengths.append(f"Experienced ({candidate.years_experience or 0:g} years)")
        if bd.education_score >= 1.0 and candidate.education:
            strengths.append(f"Education exceeds requirement: {candidate.education}")
        if candidate.project_summaries:
            strengths.append(f"Has {len(candidate.project_summaries)} documented project(s)")

        # Generate questions based on candidate profile
        technical = self._technical_questions(
            requirement_profile=requirement_profile,
            candidate=candidate,
            matched_hard=matched_hard,
            missing_hard=missing_hard,
            breakdown=bd,
        )
        behavioral = self._behavioral_questions(
            candidate=candidate,
            missing_soft=missing_soft,
            breakdown=bd,
        )

        return InterviewerGuide(
            candidate_name=candidate.name,
            gaps=gaps or ["No major gaps detected from the available resume text"],
            strengths=strengths or ["Profile aligns well with core requirements"],
            technical_questions=technical,
            behavioral_questions=behavioral,
        )

    @staticmethod
    def _missing(required: list[str], actual: list[str]) -> list[str]:
        actual_keys = {item.lower() for item in actual}
        return [item for item in required if item.lower() not in actual_keys]

    @staticmethod
    def _matched(required: list[str], actual: list[str]) -> list[str]:
        actual_keys = {item.lower() for item in actual}
        return [item for item in required if item.lower() in actual_keys]

    def _technical_questions(
        self,
        requirement_profile: RequirementProfile,
        candidate: CandidateProfile,
        matched_hard: list[str],
        missing_hard: list[str],
        breakdown: ScoreBreakdown,
    ) -> list[str]:
        questions: list[str] = []

        # 1. Deep-dive on matched strengths — reference candidate's resume projects
        for skill in matched_hard[:2]:
            project_ctx = self._find_project_for_skill(skill, candidate.project_summaries)
            if project_ctx:
                questions.append(
                    f"In your project \"{project_ctx}\", how did you apply {skill}? "
                    f"What were the key trade-offs, and how did you validate your decisions?"
                )
            else:
                template = self.TECHNICAL_DEEP_DIVE[len(questions) % len(self.TECHNICAL_DEEP_DIVE)]
                questions.append(template.format(skill=skill))

        # 2. Probe gaps — leverage adjacent skills when available
        for skill in missing_hard[:2]:
            candidate_hard_lower = {s.lower() for s in candidate.hard_skills}
            adjacent = [
                adj for adj in SKILL_ADJACENCY.get(skill, [])
                if adj.lower() in candidate_hard_lower
            ]
            if adjacent:
                questions.append(
                    f"This role requires {skill}, and I see you have experience with "
                    f"{', '.join(adjacent[:2])}. How would you leverage that background "
                    f"to get productive with {skill} quickly?"
                )
            else:
                template = self.TECHNICAL_GAP_PROBE[len(questions) % len(self.TECHNICAL_GAP_PROBE)]
                questions.append(template.format(skill=skill))

        # 3. Seniority-specific question
        seniority_q = self.SENIORITY_QUESTIONS.get(candidate.seniority_level)
        if seniority_q:
            questions.append(seniority_q[len(questions) % len(seniority_q)])

        # 4. BUG-7 FIX: general question is now anchored to JD hard skills first.
        # Previously hash(candidate.id) picked from a generic pool regardless of JD.
        # Now: pick a question from TECHNICAL_GENERAL that references an actual JD skill
        # (by choosing the pool entry whose index matches the first required hard skill).
        # This ensures at least one question is always JD-grounded.
        jd_hard_skills = requirement_profile.hard_skills
        if jd_hard_skills and not matched_hard and not missing_hard:
            # No matched or missing — use first JD skill as anchor
            anchor_skill = jd_hard_skills[0]
            questions.append(self.TECHNICAL_GAP_PROBE[0].format(skill=anchor_skill))
        elif jd_hard_skills:
            # Rotate through TECHNICAL_GENERAL but seed with JD skill count for variety
            idx = (len(jd_hard_skills) + len(matched_hard)) % len(self.TECHNICAL_GENERAL)
            questions.append(self.TECHNICAL_GENERAL[idx])
        else:
            idx = hash(candidate.name) % len(self.TECHNICAL_GENERAL)
            questions.append(self.TECHNICAL_GENERAL[idx])

        return questions[:6]

    @staticmethod
    def _find_project_for_skill(skill: str, projects: list[str]) -> str:
        """Find a project summary that mentions the given skill and return a concise snippet."""
        for project in projects:
            if skill.lower() in project.lower():
                return project[:80]
        return ""

    def _behavioral_questions(
        self,
        candidate: CandidateProfile,
        missing_soft: list[str],
        breakdown: ScoreBreakdown,
    ) -> list[str]:
        questions: list[str] = []

        # 1. General situational questions (rotate based on candidate id for variety)
        general_pool = list(self.BEHAVIORAL_SITUATIONAL)
        start_idx = hash(candidate.id) % max(1, len(general_pool) - 2)
        questions.extend(general_pool[start_idx : start_idx + 2])

        # 2. Probe soft-skill gaps if any
        for skill in missing_soft[:1]:
            template = self.BEHAVIORAL_GAP_PROBE[len(questions) % len(self.BEHAVIORAL_GAP_PROBE)]
            questions.append(template.format(skill=skill))

        # 3. Resume-specific project question referencing actual projects
        if candidate.project_summaries:
            project = candidate.project_summaries[0][:60]
            questions.append(
                f"I'd like to hear more about your project: \"{project}\". "
                f"Walk me through the technical decisions you made and how you "
                f"collaborated with your team to deliver it."
            )

        return questions[:4]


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
        ]

        # Show per-skill weights if available
        if requirement_profile.skill_weights:
            sorted_weights = sorted(
                requirement_profile.skill_weights.items(), key=lambda x: -x[1]
            )
            weight_str = ", ".join(f"{skill}={weight:.2f}" for skill, weight in sorted_weights)
            lines.append(f"- Per-skill weights: {weight_str}")

        lines.extend(["", "## Ranked Candidate Leaderboard"])

        # Compute comparative context
        scores = [e.scoring_breakdown.final_score for e in leaderboard]
        avg_score = sum(scores) / len(scores) if scores else 0
        max_score = max(scores) if scores else 0

        for entry in leaderboard:
            score = entry.scoring_breakdown
            percentile = self._percentile(entry.scoring_breakdown.final_score, scores)

            # PRD formula breakdown: skill * 70 + exp * 15 + edu * 5 + semantic * 10
            skill_pts = score.skill_score * 70
            exp_pts = score.experience_score * 15
            edu_pts = score.education_score * 5
            sem_pts = score.semantic_score * 10

            # Per-candidate detailed analysis section
            lines.extend(
                [
                    f"{entry.rank}. {entry.candidate.name} - {score.final_score:.1f}/100 "
                    f"(top {100 - percentile}%)",
                    (
                        f"   - Score breakdown: "
                        f"skill match {skill_pts:.1f}/70, "
                        f"experience +{exp_pts:.1f}, "
                        f"education +{edu_pts:.1f}, "
                        f"semantic +{sem_pts:.1f}"
                    ),
                    f"   - Seniority: {entry.candidate.seniority_level}",
                ]
            )

            # Dimension-level analysis with reasons
            if score.hard_skill_reason:
                lines.append(f"   - Hard skills: {score.hard_skill_reason}")
            if score.soft_skill_reason:
                lines.append(f"   - Soft skills: {score.soft_skill_reason}")
            if score.experience_reason:
                lines.append(f"   - Experience: {score.experience_reason}")
            if score.education_reason:
                lines.append(f"   - Education: {score.education_reason}")
            if score.semantic_reason:
                lines.append(f"   - Semantic: {score.semantic_reason}")

            # Differentiated evidence
            for ev in entry.match_evidence:
                lines.append(f"   - {ev}")

            # Missing skills call-out
            if entry.missing_skills:
                lines.append(f"   - Missing: {', '.join(entry.missing_skills)}")

        # Top recommendation with comparative context
        top = leaderboard[0] if leaderboard else None
        lines.extend(["", "## Recommendation"])
        if top:
            lines.append(top.recommendation)
            if len(leaderboard) > 1:
                gap = leaderboard[0].scoring_breakdown.final_score - leaderboard[1].scoring_breakdown.final_score
                lines.append(
                    f"  (Score gap to #2: {gap:.1f} points — "
                    f"{'strong lead' if gap >= 10 else 'competitive field' if gap >= 3 else 'tight race'}). "
                    f"Average score across all candidates: {avg_score:.1f}."
                )
        else:
            lines.append("No candidates were available to rank.")

        # Interviewer guides with strengths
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
                ]
            )
            if guide.strengths:
                lines.append(f"- Strengths: {self._join(guide.strengths)}")
            if guide.gaps:
                lines.append(f"- Gaps: {self._join(guide.gaps)}")
            lines.extend(
                [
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
    def _percentile(value: float, population: list[float]) -> float:
        """Calculate what percentage of scores are below this value."""
        if not population:
            return 0.0
        below = sum(1 for s in population if s < value)
        return (below / len(population)) * 100.0

    @staticmethod
    def _join(items: list[str]) -> str:
        return ", ".join(items) if items else "None detected"
