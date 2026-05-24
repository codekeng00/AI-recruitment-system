"""Pipeline orchestration for the Python recruitment backend."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Callable, TypedDict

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
    node_traces: list[dict]
    # HITL: recruiter can override skill weights before scoring
    custom_skill_weights: dict[str, float] | None


def _summarize_node(node_name: str, result: dict) -> str:
    """Generate a one-line summary of a node's output for tracing."""
    if node_name == "jd_analyst" and "requirement_profile" in result:
        rp = result["requirement_profile"]
        return f"Extracted {len(rp.hard_skills)} hard skills, {len(rp.soft_skills)} soft skills"
    if node_name == "resume_ingestor" and "candidates" in result:
        return f"Parsed {len(result['candidates'])} candidates"
    if node_name == "matcher_scorer" and "leaderboard" in result:
        top = result["leaderboard"][0] if result["leaderboard"] else None
        top_score = top.scoring_breakdown.final_score if top else 0
        return f"Ranked {len(result['leaderboard'])} candidates, top score: {top_score:.1f}"
    if node_name == "interviewer_strategy":
        return f"Generated {len(result.get('interviewer_guides', []))} interviewer guides"
    if node_name == "reporter":
        return "Report generated"
    return "Completed"


def _trace_node(node_name: str, node_fn: Callable) -> Callable:
    """Decorator that records execution timing, summary, and catches errors.

    On error: records the trace but does NOT re-raise. The pipeline continues
    with whatever state existed before the failed node. This ensures the
    hackathon demo always produces partial output instead of crashing.
    """

    def wrapper(state: RecruitingState) -> RecruitingState:
        start = time.monotonic()
        traces = list(state.get("node_traces", []))
        try:
            result = node_fn(state)
            elapsed = time.monotonic() - start
            traces.append({
                "node": node_name,
                "status": "success",
                "duration_seconds": round(elapsed, 3),
                "summary": _summarize_node(node_name, result),
            })
            result["node_traces"] = traces
            return result
        except Exception as exc:
            elapsed = time.monotonic() - start
            traces.append({
                "node": node_name,
                "status": "error",
                "duration_seconds": round(elapsed, 3),
                "error": str(exc),
            })
            # Return current state with trace appended -- pipeline continues
            current = dict(state)
            current["node_traces"] = traces
            return current

    return wrapper


class RecruitingWorkflow:
    """Runs modules A through E in the order defined by agent_workflow.md."""

    def __init__(self) -> None:
        self.jd_analyst = JDAnalystAgent()
        self.resume_ingestor = ResumeIngestorAgent()
        self.matcher_scorer = MatcherScorerAgent()
        self.interviewer_strategy = InterviewerStrategyAgent()
        self.reporter = ReporterAgent()
        self._graph = self._build_graph()

    def run(
        self,
        job_description: str,
        resume_texts: list[str],
        custom_skill_weights: dict[str, float] | None = None,
    ) -> WorkflowResult:
        """Run the full recruitment pipeline.

        Args:
            job_description: Raw JD text.
            resume_texts: List of raw resume texts.
            custom_skill_weights: Optional HITL override for per-skill weights.
                Keys are skill names (case-insensitive), values are new weights (0.0-1.0).
                Only specified skills are overridden; others keep their JD-inferred weights.
        """
        if not job_description.strip():
            raise ValueError("job_description is required")
        if not resume_texts:
            raise ValueError("at least one resume is required")

        initial_state: RecruitingState = {
            "job_description": job_description,
            "resume_texts": resume_texts,
        }
        if custom_skill_weights is not None:
            initial_state["custom_skill_weights"] = custom_skill_weights

        state = self._graph.invoke(initial_state) if self._graph else self._run_steps(initial_state)

        return WorkflowResult(
            requirement_profile=state.get("requirement_profile"),
            candidates=state.get("candidates", []),
            leaderboard=state.get("leaderboard", []),
            interviewer_guides=state.get("interviewer_guides", []),
            report=state.get("report", "# Error\n\nPipeline did not complete successfully."),
            vector_store_status=state.get("vector_store_status", "unknown"),
            # BUG-11 FIX: pass node_traces from state so to_dict() can serialise them.
            node_traces=state.get("node_traces", []),
        )

    def _build_graph(self):
        if StateGraph is None:
            return None

        return (
            StateGraph(RecruitingState)
            .add_node("jd_analyst", _trace_node("jd_analyst", self._jd_analyst_node))
            .add_node("resume_ingestor", _trace_node("resume_ingestor", self._resume_ingestor_node))
            .add_node("matcher_scorer", _trace_node("matcher_scorer", self._matcher_scorer_node))
            .add_node("interviewer_strategy", _trace_node("interviewer_strategy", self._interviewer_strategy_node))
            .add_node("reporter", _trace_node("reporter", self._reporter_node))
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
            traced = _trace_node(node.__name__, node)
            current.update(traced(current))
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
        rp = state["requirement_profile"]
        # HITL: apply custom skill weights if recruiter provided them
        custom_weights = state.get("custom_skill_weights")
        if custom_weights:
            merged = dict(rp.skill_weights)
            for skill_key, new_weight in custom_weights.items():
                # Match case-insensitively
                for existing in list(merged.keys()):
                    if existing.lower() == skill_key.lower():
                        merged[existing] = max(0.0, min(1.0, float(new_weight)))
                        break
            # Rebuild RequirementProfile with overridden weights
            rp = type(rp)(
                role=rp.role,
                hard_skills=rp.hard_skills,
                soft_skills=rp.soft_skills,
                years_experience=rp.years_experience,
                education=rp.education,
                industry_keywords=rp.industry_keywords,
                weights=rp.weights,
                skill_weights=merged,
            )

        leaderboard, vector_store_status = self.matcher_scorer.run(
            state["job_description"],
            rp,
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


def run_recruiting_workflow(
    job_description: str,
    resume_texts: list[str],
    custom_skill_weights: dict[str, float] | None = None,
) -> WorkflowResult:
    """Convenience function for callers that do not need to manage agent instances."""

    return RecruitingWorkflow().run(job_description, resume_texts, custom_skill_weights)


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
