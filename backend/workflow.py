"""Pipeline orchestration for the Python recruitment backend."""

from __future__ import annotations

from pathlib import Path
from typing import TypedDict

from .agents import (
    InterviewerStrategyAgent,
    JDAnalystAgent,
    MatcherScorerAgent,
    ReporterAgent,
    ResumeIngestorAgent,
)
from .models import WorkflowResult

try:
    from langgraph.graph import END, START, StateGraph
except ImportError:  # pragma: no cover - exercised when optional dependency is absent
    END = START = StateGraph = None


class RecruitingState(TypedDict, total=False):
    job_description: str
    resume_texts: list[str]
    requirement_profile: object
    candidates: list[object]
    candidate_names: list[str]
    leaderboard: list[object]
    interviewer_guides: list[object]
    report: str
    vector_store_status: str


class RecruitingWorkflow:
    """Runs modules A through E in the order defined by agent_workflow.md."""

    def __init__(self) -> None:
        self.jd_analyst = JDAnalystAgent()
        self.resume_ingestor = ResumeIngestorAgent()
        self.matcher_scorer = MatcherScorerAgent()
        self.interviewer_strategy = InterviewerStrategyAgent()
        self.reporter = ReporterAgent()
        self._graph = self._build_graph()

    def run(self, job_description: str, resume_texts: list[str]) -> WorkflowResult:
        if not job_description.strip():
            raise ValueError("job_description is required")
        if not resume_texts:
            raise ValueError("at least one resume is required")

        initial_state: RecruitingState = {
            "job_description": job_description,
            "resume_texts": resume_texts,
        }
        state = self._graph.invoke(initial_state) if self._graph else self._run_steps(initial_state)

        return WorkflowResult(
            requirement_profile=state["requirement_profile"],
            candidates=state["candidates"],
            leaderboard=state["leaderboard"],
            interviewer_guides=state["interviewer_guides"],
            report=state["report"],
            vector_store_status=state["vector_store_status"],
        )

    def _build_graph(self):
        if StateGraph is None:
            return None

        return (
            StateGraph(RecruitingState)
            .add_node("jd_analyst", self._jd_analyst_node)
            .add_node("resume_ingestor", self._resume_ingestor_node)
            .add_node("matcher_scorer", self._matcher_scorer_node)
            .add_node("interviewer_strategy", self._interviewer_strategy_node)
            .add_node("reporter", self._reporter_node)
            .add_edge(START, "jd_analyst")
            .add_edge("jd_analyst", "resume_ingestor")
            .add_edge("resume_ingestor", "matcher_scorer")
            .add_edge("matcher_scorer", "interviewer_strategy")
            .add_edge("interviewer_strategy", "reporter")
            .add_edge("reporter", END)
            .compile()
        )

    def _run_steps(self, state: RecruitingState) -> RecruitingState:
        current = dict(state)
        for node in (
            self._jd_analyst_node,
            self._resume_ingestor_node,
            self._matcher_scorer_node,
            self._interviewer_strategy_node,
            self._reporter_node,
        ):
            current.update(node(current))
        return current

    def _jd_analyst_node(self, state: RecruitingState) -> RecruitingState:
        return {"requirement_profile": self.jd_analyst.run(state["job_description"])}

    def _resume_ingestor_node(self, state: RecruitingState) -> RecruitingState:
        candidates = self.resume_ingestor.run(
            state["resume_texts"],
            state["requirement_profile"],
        )
        return {
            "candidates": candidates,
            "candidate_names": [candidate.name for candidate in candidates],
        }

    def _matcher_scorer_node(self, state: RecruitingState) -> RecruitingState:
        leaderboard, vector_store_status = self.matcher_scorer.run(
            state["job_description"],
            state["requirement_profile"],
            state["candidates"],
        )
        return {"leaderboard": leaderboard, "vector_store_status": vector_store_status}

    def _interviewer_strategy_node(self, state: RecruitingState) -> RecruitingState:
        return {
            "interviewer_guides": self.interviewer_strategy.run(
                state["requirement_profile"],
                state["leaderboard"],
            )
        }

    def _reporter_node(self, state: RecruitingState) -> RecruitingState:
        return {
            "report": self.reporter.run(
                state["requirement_profile"],
                state["leaderboard"],
                state["interviewer_guides"],
                state["vector_store_status"],
            )
        }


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
