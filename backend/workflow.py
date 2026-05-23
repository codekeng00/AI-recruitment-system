"""Pipeline orchestration for the Python recruitment backend."""

from __future__ import annotations

from pathlib import Path

from .agents import (
    InterviewerStrategyAgent,
    JDAnalystAgent,
    MatcherScorerAgent,
    ReporterAgent,
    ResumeIngestorAgent,
)
from .models import WorkflowResult


class RecruitingWorkflow:
    """Runs modules A through E in the order defined by agent_workflow.md."""

    def __init__(self) -> None:
        self.jd_analyst = JDAnalystAgent()
        self.resume_ingestor = ResumeIngestorAgent()
        self.matcher_scorer = MatcherScorerAgent()
        self.interviewer_strategy = InterviewerStrategyAgent()
        self.reporter = ReporterAgent()

    def run(self, job_description: str, resume_texts: list[str]) -> WorkflowResult:
        if not job_description.strip():
            raise ValueError("job_description is required")
        if not resume_texts:
            raise ValueError("at least one resume is required")

        requirement_profile = self.jd_analyst.run(job_description)
        candidates = self.resume_ingestor.run(resume_texts, requirement_profile)
        leaderboard, vector_store_status = self.matcher_scorer.run(
            job_description,
            requirement_profile,
            candidates,
        )
        interviewer_guides = self.interviewer_strategy.run(requirement_profile, leaderboard)
        report = self.reporter.run(
            requirement_profile,
            leaderboard,
            interviewer_guides,
            vector_store_status,
        )

        return WorkflowResult(
            requirement_profile=requirement_profile,
            candidates=candidates,
            leaderboard=leaderboard,
            interviewer_guides=interviewer_guides,
            report=report,
            vector_store_status=vector_store_status,
        )


def run_recruiting_workflow(job_description: str, resume_texts: list[str]) -> WorkflowResult:
    """Convenience function for callers that do not need to manage agent instances."""

    return RecruitingWorkflow().run(job_description, resume_texts)


def read_resume_file(path: str | Path) -> str:
    """Read TXT/PDF/DOCX resumes with optional parser dependencies.

    TXT files work with the standard library. PDF and DOCX parsing use optional
    packages if present: pypdf for PDF, python-docx for DOCX.
    """

    file_path = Path(path)
    suffix = file_path.suffix.lower()
    if suffix in {".txt", ".md", ""}:
        return file_path.read_text(encoding="utf-8")
    if suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError as exc:
            raise RuntimeError("Install pypdf to parse PDF resumes") from exc
        reader = PdfReader(str(file_path))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    if suffix == ".docx":
        try:
            from docx import Document
        except ImportError as exc:
            raise RuntimeError("Install python-docx to parse DOCX resumes") from exc
        document = Document(str(file_path))
        return "\n".join(paragraph.text for paragraph in document.paragraphs)
    raise ValueError(f"Unsupported resume file type: {suffix}")
