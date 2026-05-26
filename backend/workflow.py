"""Pipeline orchestration for the Python recruitment backend."""

from __future__ import annotations

import io
import os
import shutil
import time
import uuid
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, TypedDict

from .agents import (
    InterviewerStrategyAgent,
    JDAnalystAgent,
    MatcherScorerAgent,
    ReporterAgent,
    ResumeIngestorAgent,
)
from .decision_policy import evaluate_route_policy
from .models import WorkflowResult

try:
    from langgraph.graph import END, START, StateGraph
except ImportError:  # pragma: no cover - exercised when optional dependency is absent
    END = START = StateGraph = None


class RecruitingState(TypedDict, total=False):
    job_description: str
    resume_texts: list[str]
    resume_sources: list[str]
    requirement_profile: object
    candidates: list[object]
    candidate_names: list[str]
    leaderboard: list[object]
    interviewer_guides: list[object]
    report: str
    vector_store_status: str
    node_traces: list[dict]
    errors: list[dict]
    confidence_scores: dict[str, float]
    retry_counts: dict[str, int]
    node_statuses: dict[str, str]
    partial_report: bool
    status: str
    session_id: str
    # HITL: recruiter can override skill weights before scoring
    custom_skill_weights: dict[str, float] | None
    clarification_required: bool
    clarification_questions: list[dict]
    clarification_answers: dict[str, str]
    ambiguity_score: float
    missing_jd_fields: list[str]
    conflicting_jd_fields: list[str]
    assumptions: list[str]
    human_action_required: bool
    pause_reason: str
    quality_scores: dict[str, float]
    quality_findings: list[dict]
    repair_plan: dict
    route_history: list[dict]
    repair_counts: dict[str, int]
    last_successful_node: str
    special_cases: list[dict]
    excluded_candidates: list[dict]
    duplicate_candidates: list[dict]
    parsing_failures: list[dict]
    incomplete_candidates: list[dict]
    missing_jd_requirements: list[str]
    decision_log: list[dict]
    workflow_goal: str
    success_criteria: list[str]
    execution_plan: list[dict]
    current_plan_step: str
    agent_actions: list[dict]
    learning_signals: list[dict]
    human_checkpoints: list[dict]
    evidence_records: list[dict]
    # Chat Q&A state: tracks which candidate the user is currently asking about
    active_candidate_id: str
    active_candidate_name: str
    active_skill_matrix: dict


MAX_NODE_RETRIES = 1
LOW_CONFIDENCE_THRESHOLD = 0.55
CRITICAL_NODES = {"jd_analyst", "resume_ingestor", "matcher_scorer"}
MAX_TOTAL_REPAIRS = 3
MAX_REPAIRS_PER_NODE = 1


PROTECTED_ATTRIBUTE_RE = re.compile(
    r"\b(?:male|female|man|woman|asian|black|white|hispanic|latino|latina|"
    r"muslim|christian|buddhist|hindu|jewish|single|married|age\s*[:\-]?\s*\d{1,3}|"
    r"\d{1,3}\s*(?:years old|y/o))\b",
    re.I,
)


def _configure_tesseract(pytesseract_module) -> None:
    """Point pytesseract at common Windows install paths when PATH is stale."""

    configured = os.environ.get("TESSERACT_CMD")
    candidates = [
        configured,
        shutil.which("tesseract"),
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            if hasattr(pytesseract_module, "pytesseract"):
                pytesseract_module.pytesseract.tesseract_cmd = candidate
            return


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _decision(
    state: RecruitingState,
    *,
    from_node: str,
    to_node: str,
    decision: str,
    reason: str,
    confidence: float,
    factors_considered: list[str] | None = None,
    factors: dict | None = None,
) -> dict:
    log = list(state.get("decision_log", []))
    record = {
        "decision_id": f"decision-{len(log) + 1:03d}",
        "from_node": from_node,
        "to_node": to_node,
        "decision": decision,
        "factors_considered": factors_considered or [],
        "factors": factors or {},
        "reason": reason,
        "confidence": round(confidence, 3),
        "created_at": _now_iso(),
    }
    log.append(record)
    return {"decision_log": log}


def _checkpoint(
    state: RecruitingState,
    *,
    stage: str,
    reason: str,
    required_action: str,
    blocking: bool,
) -> dict:
    checkpoints = list(state.get("human_checkpoints", []))
    checkpoint_id = f"cp-{len(checkpoints) + 1:03d}"
    checkpoints.append({
        "checkpoint_id": checkpoint_id,
        "stage": stage,
        "reason": reason,
        "required_action": required_action,
        "blocking": blocking,
        "created_at": _now_iso(),
    })
    return {"human_checkpoints": checkpoints}


def _agent_action(
    state: RecruitingState,
    node_name: str,
    status: str,
    confidence: float,
    summary: str,
    validation_errors: list[str],
) -> dict:
    actions = list(state.get("agent_actions", []))
    next_action_hint = "ask_human" if status == "failed" else "repair" if validation_errors else "continue"
    actions.append({
        "action_id": f"act-{len(actions) + 1:03d}",
        "agent": node_name,
        "action": node_name,
        "status": status,
        "confidence": round(confidence, 3),
        "warnings": validation_errors,
        "evidence_ids": [],
        "next_action_hint": next_action_hint,
        "summary": summary,
        "created_at": _now_iso(),
    })
    return {"agent_actions": actions}


def _add_evidence(
    state: RecruitingState,
    *,
    candidate_id: str = "",
    candidate_name: str = "",
    doc_type: str,
    source_file: str,
    field: str,
    text: str,
    confidence: float,
) -> dict:
    records = list(state.get("evidence_records", []))
    if not str(text).strip():
        return {"evidence_records": records}
    records.append({
        "evidence_id": f"ev-{len(records) + 1:04d}",
        "session_id": state.get("session_id", ""),
        "candidate_id": candidate_id,
        "candidate_name": candidate_name,
        "doc_type": doc_type,
        "source_file": source_file,
        "field": field,
        "text": str(text)[:1200],
        "confidence": round(confidence, 3),
    })
    return {"evidence_records": records}


def _quality_finding(
    node: str,
    severity: str,
    finding: str,
    suspected_source: str,
    recommended_route: str,
) -> dict:
    return {
        "node": node,
        "severity": severity,
        "finding": finding,
        "suspected_source": suspected_source,
        "recommended_route": recommended_route,
    }


def _route_back(
    state: RecruitingState,
    *,
    from_node: str,
    to_node: str,
    reason: str,
) -> dict:
    repair_counts = dict(state.get("repair_counts", {}))
    route_history = list(state.get("route_history", []))
    total_repairs = sum(repair_counts.values())
    current_count = repair_counts.get(to_node, 0)

    if total_repairs >= MAX_TOTAL_REPAIRS or current_count >= MAX_REPAIRS_PER_NODE:
        decision_update = _decision(
            state,
            from_node=from_node,
            to_node="NEEDS_REVIEW",
            decision="escalate",
            reason=f"Repair limit reached before routing to {to_node}: {reason}",
            confidence=0.9,
            factors_considered=["repair_counts", "repair_budget"],
            factors={"repair_counts": repair_counts, "max_total_repairs": MAX_TOTAL_REPAIRS},
        )
        return {
            **decision_update,
            "status": "needs_review",
            "partial_report": True,
            "human_action_required": True,
            "pause_reason": "Self-correction repair limit reached.",
            "repair_plan": {},
        }

    repair_counts[to_node] = current_count + 1
    route_history.append({
        "from": from_node,
        "to": to_node,
        "reason": reason,
        "attempt": repair_counts[to_node],
    })
    decision_update = _decision(
        state,
        from_node=from_node,
        to_node=to_node,
        decision="reroute",
        reason=reason,
        confidence=0.8,
        factors_considered=["repair_counts", "repair_budget"],
        factors={"repair_counts": repair_counts, "target_node": to_node},
    )
    return {
        **decision_update,
        "route_history": route_history,
        "repair_counts": repair_counts,
        "repair_plan": {"target_node": to_node, "reason": reason, "max_attempts": MAX_REPAIRS_PER_NODE},
    }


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
    if node_name.endswith("quality_gate"):
        return f"Recorded {len(result.get('quality_findings', []))} quality findings"
    if node_name == "case_detection":
        return f"Detected {len(result.get('special_cases', []))} special cases"
    if node_name == "clarification_agent":
        return f"Prepared {len(result.get('clarification_questions', []))} clarification questions"
    return "Completed"


def _confidence_for_node(node_name: str, state: RecruitingState) -> float:
    if node_name == "jd_analyst":
        rp = state.get("requirement_profile")
        if not rp:
            return 0.0
        signals = [
            bool(getattr(rp, "role", "")) and getattr(rp, "role", "") != "Unknown role",
            bool(getattr(rp, "hard_skills", [])),
            bool(getattr(rp, "soft_skills", [])),
            getattr(rp, "years_experience", None) is not None,
            getattr(rp, "education", None) is not None,
        ]
        return 0.35 + (sum(signals) / len(signals)) * 0.65
    if node_name == "resume_ingestor":
        candidates = state.get("candidates", [])
        if not candidates:
            return 0.0
        quality_scores = [getattr(candidate, "parsing_quality_score", 60) for candidate in candidates]
        return max(0.0, min(1.0, sum(quality_scores) / (len(quality_scores) * 100)))
    if node_name == "matcher_scorer":
        leaderboard = state.get("leaderboard", [])
        if not leaderboard:
            return 0.0
        scores = [entry.scoring_breakdown.final_score for entry in leaderboard]
        return max(0.4, min(1.0, (sum(scores) / len(scores)) / 100))
    if node_name == "interviewer_strategy":
        guides = state.get("interviewer_guides", [])
        return 0.9 if guides else 0.45
    if node_name == "reporter":
        report = state.get("report", "")
        return 0.9 if len(report) > 300 else 0.45
    if node_name.endswith("quality_gate"):
        findings = state.get("quality_findings", [])
        return 0.9 if not findings else 0.7
    return 0.75


def _validation_errors(node_name: str, state: RecruitingState) -> list[str]:
    errors: list[str] = []
    if node_name == "jd_analyst":
        rp = state.get("requirement_profile")
        if not rp:
            return ["JD parsing did not return a requirement profile."]
        if not getattr(rp, "role", "") or getattr(rp, "role", "") == "Unknown role":
            errors.append("JD role title is missing or ambiguous.")
        if not getattr(rp, "hard_skills", []) and not getattr(rp, "soft_skills", []):
            errors.append("JD skills were not detected.")
    elif node_name == "resume_ingestor":
        candidates = state.get("candidates", [])
        if not candidates:
            return ["No candidates were parsed from the resumes."]
        for candidate in candidates:
            if not getattr(candidate, "name", ""):
                errors.append(f"{candidate.id} is missing a candidate name.")
            if not getattr(candidate, "hard_skills", []) and not getattr(candidate, "soft_skills", []):
                errors.append(f"{candidate.name} has no detected skills.")
            if getattr(candidate, "parsing_quality_score", 100) < 60:
                errors.append(f"{candidate.name} has low parsing quality.")
    elif node_name == "matcher_scorer":
        if not state.get("leaderboard"):
            errors.append("Scoring did not produce a leaderboard.")
    elif node_name == "interviewer_strategy":
        if not state.get("interviewer_guides"):
            errors.append("Interview guide generation produced no guides.")
    elif node_name == "reporter":
        if not state.get("report"):
            errors.append("Report generation produced no report.")
    return errors


def _next_after_node(node_name: str, next_node: str | None) -> Callable:
    def route(state: RecruitingState) -> str:
        status = state.get("node_statuses", {}).get(node_name, "success")
        retry_count = state.get("retry_counts", {}).get(node_name, 0)
        confidence = state.get("confidence_scores", {}).get(node_name, 1.0)
        should_retry = status in {"failed", "partial", "low_confidence"} or confidence < LOW_CONFIDENCE_THRESHOLD
        if should_retry and retry_count <= MAX_NODE_RETRIES:
            return "retry"
        if node_name in CRITICAL_NODES and status == "failed":
            return "stop"
        return "continue" if next_node else "stop"

    return route


def _trace_node(node_name: str, node_fn: Callable) -> Callable:
    """Decorator that records execution timing, summary, and catches errors.

    On error: records the trace but does NOT re-raise. The pipeline continues
    with whatever state existed before the failed node. This ensures the
    hackathon demo always produces partial output instead of crashing.
    """

    def wrapper(state: RecruitingState) -> RecruitingState:
        start = time.monotonic()
        traces = list(state.get("node_traces", []))
        retry_counts = dict(state.get("retry_counts", {}))
        retry_counts[node_name] = retry_counts.get(node_name, 0) + 1
        errors = list(state.get("errors", []))
        confidence_scores = dict(state.get("confidence_scores", {}))
        node_statuses = dict(state.get("node_statuses", {}))
        try:
            result = node_fn(state)
            merged = {**state, **result}
            elapsed = time.monotonic() - start
            confidence = _confidence_for_node(node_name, merged)
            validation_errors = _validation_errors(node_name, merged)
            if validation_errors:
                for message in validation_errors:
                    errors.append({"node": node_name, "message": message})
            status = "success"
            if validation_errors:
                status = "partial" if retry_counts[node_name] > MAX_NODE_RETRIES else "low_confidence"
            if confidence < LOW_CONFIDENCE_THRESHOLD:
                status = "low_confidence" if retry_counts[node_name] <= MAX_NODE_RETRIES else "partial"
            confidence_scores[node_name] = round(confidence, 3)
            node_statuses[node_name] = status
            summary = _summarize_node(node_name, result)
            traces.append({
                "node": node_name,
                "status": status,
                "duration_seconds": round(elapsed, 3),
                "summary": summary,
                "confidence": round(confidence, 3),
                "attempt": retry_counts[node_name],
                "validation_errors": validation_errors,
            })
            action_update = _agent_action(merged, node_name, status, confidence, summary, validation_errors)
            result["node_traces"] = traces
            result["retry_counts"] = retry_counts
            result["errors"] = errors
            result["confidence_scores"] = confidence_scores
            result["node_statuses"] = node_statuses
            result["agent_actions"] = action_update["agent_actions"]
            result["partial_report"] = bool(validation_errors) or result.get("partial_report", False) or state.get("partial_report", False)
            existing_status = result.get("status") or state.get("status")
            if existing_status in {"needs_clarification", "needs_review", "failed"}:
                result["status"] = existing_status
            else:
                result["status"] = "partial" if result["partial_report"] else "success"
            return result
        except Exception as exc:
            elapsed = time.monotonic() - start
            errors.append({"node": node_name, "message": str(exc)})
            node_statuses[node_name] = "failed"
            confidence_scores[node_name] = 0.0
            traces.append({
                "node": node_name,
                "status": "failed",
                "duration_seconds": round(elapsed, 3),
                "error": str(exc),
                "confidence": 0.0,
                "attempt": retry_counts[node_name],
            })
            # Return current state with trace appended -- pipeline continues
            current = dict(state)
            action_update = _agent_action(current, node_name, "failed", 0.0, f"Failed: {exc}", [str(exc)])
            current["node_traces"] = traces
            current["retry_counts"] = retry_counts
            current["errors"] = errors
            current["confidence_scores"] = confidence_scores
            current["node_statuses"] = node_statuses
            current["agent_actions"] = action_update["agent_actions"]
            current["partial_report"] = True
            current["status"] = "failed" if node_name in CRITICAL_NODES else "partial"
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
        clarification_answers: dict[str, str] | None = None,
        session_id: str | None = None,
        initial_parsing_failures: list[dict] | None = None,
        resume_sources: list[str] | None = None,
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
        if not resume_texts and not initial_parsing_failures:
            raise ValueError("at least one resume is required")
        if clarification_answers:
            answer_block = "\n\nRecruiter clarification answers:\n" + "\n".join(
                f"- {key}: {value}" for key, value in clarification_answers.items()
            )
            job_description = f"{job_description.strip()}{answer_block}"

        initial_state: RecruitingState = {
            "session_id": session_id or str(uuid.uuid4()),
            "job_description": job_description,
            "resume_texts": resume_texts,
            "resume_sources": list(resume_sources or []),
            "errors": [],
            "confidence_scores": {},
            "quality_scores": {},
            "retry_counts": {},
            "repair_counts": {},
            "node_statuses": {},
            "partial_report": False,
            "status": "running",
            "quality_findings": [],
            "route_history": [],
            "decision_log": [],
            "workflow_goal": "Produce a fair, evidence-grounded candidate ranking and interview plan.",
            "success_criteria": [
                "JD requirements are clear enough to score",
                "Candidate profiles are parsed with acceptable quality",
                "Scores include evidence and are explainable",
                "Report is grounded in candidate evidence",
                "Human review is requested for high-impact uncertainty",
            ],
            "execution_plan": [],
            "current_plan_step": "case_detection",
            "agent_actions": [],
            "learning_signals": [],
            "human_checkpoints": [],
            "evidence_records": [],
            "special_cases": [],
            "excluded_candidates": [],
            "duplicate_candidates": [],
            "parsing_failures": list(initial_parsing_failures or []),
            "incomplete_candidates": [],
            "missing_jd_requirements": [],
            "clarification_questions": [],
            "clarification_answers": dict(clarification_answers or {}),
            "assumptions": [],
            "human_action_required": False,
            "pause_reason": "",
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
            session_id=state.get("session_id", ""),
            status=state.get("status", "success"),
            partial_report=state.get("partial_report", False),
            errors=state.get("errors", []),
            confidence_scores=state.get("confidence_scores", {}),
            quality_scores=state.get("quality_scores", {}),
            quality_findings=state.get("quality_findings", []),
            special_cases=state.get("special_cases", []),
            excluded_candidates=state.get("excluded_candidates", []),
            duplicate_candidates=state.get("duplicate_candidates", []),
            parsing_failures=state.get("parsing_failures", []),
            incomplete_candidates=state.get("incomplete_candidates", []),
            missing_jd_requirements=state.get("missing_jd_requirements", []),
            clarification_questions=state.get("clarification_questions", []),
            clarification_answers=state.get("clarification_answers", {}),
            route_history=state.get("route_history", []),
            decision_log=state.get("decision_log", []),
            human_action_required=state.get("human_action_required", False),
            pause_reason=state.get("pause_reason", ""),
            assumptions=state.get("assumptions", []),
            workflow_goal=state.get("workflow_goal", ""),
            success_criteria=state.get("success_criteria", []),
            execution_plan=state.get("execution_plan", []),
            current_plan_step=state.get("current_plan_step", ""),
            agent_actions=state.get("agent_actions", []),
            learning_signals=state.get("learning_signals", []),
            human_checkpoints=state.get("human_checkpoints", []),
            evidence_records=state.get("evidence_records", []),
        )

    def _build_graph(self):
        if StateGraph is None:
            return None

        graph = StateGraph(RecruitingState)
        graph.add_node("case_detection", _trace_node("case_detection", self._case_detection_node))
        graph.add_node("jd_analyst", _trace_node("jd_analyst", self._jd_analyst_node))
        graph.add_node("jd_quality_gate", _trace_node("jd_quality_gate", self._jd_quality_gate_node))
        graph.add_node("clarification_agent", _trace_node("clarification_agent", self._clarification_agent_node))
        graph.add_node("resume_ingestor", _trace_node("resume_ingestor", self._resume_ingestor_node))
        graph.add_node("resume_quality_gate", _trace_node("resume_quality_gate", self._resume_quality_gate_node))
        graph.add_node("matcher_scorer", _trace_node("matcher_scorer", self._matcher_scorer_node))
        graph.add_node("scoring_quality_gate", _trace_node("scoring_quality_gate", self._scoring_quality_gate_node))
        graph.add_node("interviewer_strategy", _trace_node("interviewer_strategy", self._interviewer_strategy_node))
        graph.add_node("reporter", _trace_node("reporter", self._reporter_node))
        graph.add_node("report_quality_gate", _trace_node("report_quality_gate", self._report_quality_gate_node))
        graph.add_node("supervisor_after_jd", _trace_node("supervisor", lambda state: self._supervisor_node(state, "jd_quality_gate")))
        graph.add_node("supervisor_after_resume", _trace_node("supervisor", lambda state: self._supervisor_node(state, "resume_quality_gate")))
        graph.add_node("supervisor_after_scoring", _trace_node("supervisor", lambda state: self._supervisor_node(state, "scoring_quality_gate")))
        graph.add_node("supervisor_after_report", _trace_node("supervisor", lambda state: self._supervisor_node(state, "report_quality_gate")))

        graph.add_edge(START, "case_detection")
        graph.add_conditional_edges("case_detection", self._route_after_case_detection, {
            "continue": "jd_analyst", "stop": END,
        })
        graph.add_edge("jd_analyst", "jd_quality_gate")
        graph.add_edge("jd_quality_gate", "supervisor_after_jd")
        graph.add_conditional_edges("supervisor_after_jd", self._route_after_jd_quality, {
            "clarify": "clarification_agent",
            "repair_jd": "jd_analyst",
            "continue": "resume_ingestor",
            "stop": END,
        })
        graph.add_edge("clarification_agent", END)
        graph.add_edge("resume_ingestor", "resume_quality_gate")
        graph.add_edge("resume_quality_gate", "supervisor_after_resume")
        graph.add_conditional_edges("supervisor_after_resume", self._route_after_resume_quality, {
            "repair_resume": "resume_ingestor",
            "continue": "matcher_scorer",
            "stop": END,
        })
        graph.add_edge("matcher_scorer", "scoring_quality_gate")
        graph.add_edge("scoring_quality_gate", "supervisor_after_scoring")
        graph.add_conditional_edges("supervisor_after_scoring", self._route_after_scoring_quality, {
            "repair_jd": "jd_analyst",
            "repair_resume": "resume_ingestor",
            "repair_scoring": "matcher_scorer",
            "continue": "interviewer_strategy",
            "stop": END,
        })
        graph.add_edge("interviewer_strategy", "reporter")
        graph.add_edge("reporter", "report_quality_gate")
        graph.add_edge("report_quality_gate", "supervisor_after_report")
        graph.add_conditional_edges("supervisor_after_report", self._route_after_report_quality, {
            "repair_report": "reporter",
            "stop": END,
        })
        return graph.compile()

    def _run_steps(self, state: RecruitingState) -> RecruitingState:
        current = dict(state)
        for node in (
            self._case_detection_node,
            self._jd_analyst_node,
            self._jd_quality_gate_node,
            lambda current: self._supervisor_node(current, "jd_quality_gate"),
            self._resume_ingestor_node,
            self._resume_quality_gate_node,
            lambda current: self._supervisor_node(current, "resume_quality_gate"),
            self._matcher_scorer_node,
            self._scoring_quality_gate_node,
            lambda current: self._supervisor_node(current, "scoring_quality_gate"),
            self._interviewer_strategy_node,
            self._reporter_node,
            self._report_quality_gate_node,
            lambda current: self._supervisor_node(current, "report_quality_gate"),
        ):
            node_name = getattr(node, "__name__", "supervisor")
            traced = _trace_node("supervisor" if node_name == "<lambda>" else node_name, node)
            current.update(traced(current))
            if current.get("status") in {"needs_clarification", "needs_review", "failed"}:
                break
        return current

    def _supervisor_node(self, state: RecruitingState, observed_node: str = "workflow") -> RecruitingState:
        plan = list(state.get("execution_plan", []))
        policy = evaluate_route_policy(state, observed_node)
        next_action = policy["route"]
        reason = policy["reason"]

        plan.append({
            "step": len(plan) + 1,
            "observed_node": observed_node,
            "goal": state.get("workflow_goal", ""),
            "action": next_action,
            "reason": reason,
            "confidence": round(policy["confidence"], 3),
            "created_at": _now_iso(),
        })

        return {
            "execution_plan": plan,
            "current_plan_step": observed_node,
            **_decision(
                state,
                from_node="supervisor",
                to_node=next_action,
                decision=next_action,
                reason=reason,
                confidence=policy["confidence"],
                factors_considered=list(policy["factors"].keys()),
                factors=policy["factors"],
            ),
        }

    def _case_detection_node(self, state: RecruitingState) -> RecruitingState:
        special_cases = list(state.get("special_cases", []))
        findings = list(state.get("quality_findings", []))
        updates: RecruitingState = {}

        if PROTECTED_ATTRIBUTE_RE.search(state["job_description"]):
            special_cases.append({
                "type": "bias_sensitive_jd",
                "severity": "high",
                "message": "The JD appears to include protected or irrelevant personal attributes.",
                "action": "needs_review",
            })
            findings.append(_quality_finding(
                "case_detection",
                "high",
                "Protected or irrelevant personal attributes appear in the JD.",
                "job_description",
                "NEEDS_REVIEW",
            ))
            updates.update({
                "status": "needs_review",
                "partial_report": True,
                "human_action_required": True,
                "pause_reason": "JD contains bias-sensitive requirements that require human review.",
            })
            updates.update(_checkpoint(
                state,
                stage="case_detection",
                reason="JD contains protected or irrelevant personal attributes.",
                required_action="Remove protected-attribute requirements before scoring candidates.",
                blocking=True,
            ))

        if not state.get("resume_texts") and state.get("parsing_failures"):
            special_cases.append({
                "type": "empty_candidate_pool",
                "severity": "critical",
                "message": "No readable resumes remained after file parsing.",
                "action": "failed",
            })
            updates.update({
                "status": "failed",
                "partial_report": True,
                "human_action_required": True,
                "pause_reason": "No readable resumes were available.",
            })
            updates.update(_checkpoint(
                {**state, **updates},
                stage="case_detection",
                reason="No readable resumes remained after parsing.",
                required_action="Upload readable PDF, DOCX, TXT, or OCR-supported resume files.",
                blocking=True,
            ))

        decision_update = _decision(
            state,
            from_node="START",
            to_node="case_detection",
            decision="inspect",
            reason="Checked JD and candidate pool for explicit special-case branches.",
            confidence=0.86,
        )
        return {
            **decision_update,
            **updates,
            "special_cases": special_cases,
            "quality_findings": findings,
        }

    def _route_after_case_detection(self, state: RecruitingState) -> str:
        return "stop" if state.get("status") in {"needs_review", "failed"} else "continue"

    def _jd_analyst_node(self, state: RecruitingState) -> RecruitingState:
        rp = self.jd_analyst.run(state["job_description"])
        assumptions = list(state.get("assumptions", []))
        if state.get("clarification_answers"):
            assumptions.append("Recruiter clarification answers were appended to the JD before extraction.")
            rp.assumptions = list(dict.fromkeys([*rp.assumptions, *assumptions]))
            rp.evidence.append({
                "field": "clarification_answers",
                "value": state["clarification_answers"],
                "source": "recruiter_clarification",
                "confidence": 1.0,
            })
        evidence_state = dict(state)
        for skill in [*rp.hard_skills, *rp.soft_skills]:
            evidence_state.update(_add_evidence(
                evidence_state,
                doc_type="job_description",
                source_file="job_description",
                field="required_skill",
                text=skill,
                confidence=0.82,
            ))
        if rp.years_experience is not None:
            evidence_state.update(_add_evidence(
                evidence_state,
                doc_type="job_description",
                source_file="job_description",
                field="years_experience",
                text=f"{rp.years_experience:g} years",
                confidence=0.78,
            ))
        if rp.education:
            evidence_state.update(_add_evidence(
                evidence_state,
                doc_type="job_description",
                source_file="job_description",
                field="education",
                text=rp.education,
                confidence=0.78,
            ))
        return {
            "requirement_profile": rp,
            "assumptions": assumptions,
            "evidence_records": evidence_state.get("evidence_records", []),
        }

    def _jd_quality_gate_node(self, state: RecruitingState) -> RecruitingState:
        rp = state.get("requirement_profile")
        missing: list[str] = []
        conflicts: list[str] = []
        questions: list[dict] = []
        findings = list(state.get("quality_findings", []))
        assumptions = list(state.get("assumptions", []))

        role = getattr(rp, "role", "Unknown role") if rp else "Unknown role"
        hard_skills = getattr(rp, "hard_skills", []) if rp else []
        soft_skills = getattr(rp, "soft_skills", []) if rp else []
        jd_confidence = state.get("confidence_scores", {}).get("jd_analyst", 0.0)
        jd_text = state["job_description"].lower()

        generic_role = role.lower() in {"developer needed", "engineer needed", "developer", "engineer"}
        if not role or role == "Unknown role" or (generic_role and not hard_skills and not soft_skills):
            missing.append("role")
            questions.append({
                "id": "target_role",
                "question": "Which specific role should candidates be evaluated for?",
                "reason": "The JD role title is missing or too generic to drive reliable scoring.",
            })
        elif generic_role:
            assumptions.append("The JD role title is generic, so scoring relies primarily on explicit skills and experience signals.")
        if not hard_skills and not soft_skills:
            missing.append("skills")
            questions.append({
                "id": "required_skills",
                "question": "Which skills are mandatory for this role?",
                "reason": "The JD does not separate or list enough requirements for skill scoring.",
            })
        if re.search(r"\b(?:junior|entry[- ]level|graduate)\b", jd_text) and re.search(r"\b(?:senior|lead|principal|[6-9]\+?\s*years|1[0-9]\+?\s*years)\b", jd_text):
            conflicts.append("seniority")
            questions.append({
                "id": "seniority_level",
                "question": "What seniority level should candidates be scored against?",
                "reason": "The JD contains junior/entry-level and senior/lead experience signals.",
            })
        if not getattr(rp, "years_experience", None):
            missing.append("seniority_or_years")
            assumptions.append("The JD did not specify seniority or years of experience, so experience is treated as a differentiator, not a hard requirement.")

        ambiguity_score = min(1.0, 0.2 * len(missing) + 0.3 * len(conflicts) + (0.25 if jd_confidence < 0.65 else 0.0))
        needs_clarification = bool(questions) and (
            "role" in missing or "skills" in missing or conflicts or jd_confidence < 0.65
        ) and not state.get("clarification_answers")

        quality_scores = dict(state.get("quality_scores", {}))
        quality_scores["jd_extraction_quality"] = round(max(0.0, 1.0 - ambiguity_score), 3)

        if missing:
            findings.append(_quality_finding(
                "jd_quality_gate",
                "medium" if not needs_clarification else "high",
                f"Missing JD fields: {', '.join(missing)}.",
                "jd_analyst",
                "clarification_agent" if needs_clarification else "resume_ingestor",
            ))

        updates: RecruitingState = {
            "ambiguity_score": round(ambiguity_score, 3),
            "missing_jd_fields": missing,
            "conflicting_jd_fields": conflicts,
            "missing_jd_requirements": missing,
            "quality_scores": quality_scores,
            "quality_findings": findings,
            "assumptions": list(dict.fromkeys(assumptions)),
        }
        if needs_clarification:
            updates.update({
                "status": "needs_clarification",
                "partial_report": True,
                "clarification_required": True,
                "human_action_required": True,
                "pause_reason": "JD is ambiguous",
                "clarification_questions": questions[:3],
            })
            updates.update(_checkpoint(
                {**state, **updates},
                stage="jd_quality_gate",
                reason="JD is too ambiguous to score reliably.",
                required_action="Answer the clarification questions for role, required skills, or seniority.",
                blocking=True,
            ))
            updates.update(_decision(
                state,
                from_node="jd_quality_gate",
                to_node="clarification_agent",
                decision="pause",
                reason="JD ambiguity affects ranking reliability.",
                confidence=0.88,
                factors_considered=["jd_quality", "missing_jd_fields", "conflicting_jd_fields"],
                factors={
                    "jd_quality": quality_scores["jd_extraction_quality"],
                    "missing_jd_fields": missing,
                    "conflicting_jd_fields": conflicts,
                },
            ))
        else:
            updates.update(_decision(
                state,
                from_node="jd_quality_gate",
                to_node="resume_ingestor",
                decision="continue",
                reason="JD quality is sufficient for candidate parsing and scoring.",
                confidence=quality_scores["jd_extraction_quality"],
                factors_considered=["jd_quality", "missing_jd_fields", "clarification_answers"],
                factors={
                    "jd_quality": quality_scores["jd_extraction_quality"],
                    "missing_jd_fields": missing,
                    "clarification_answers": bool(state.get("clarification_answers")),
                },
            ))
        return updates

    def _route_after_jd_quality(self, state: RecruitingState) -> str:
        policy = evaluate_route_policy(state, "jd_quality_gate")
        if state.get("status") == "needs_clarification":
            return "clarify"
        if state.get("status") in {"needs_review", "failed"} or policy["route"] == "ask_human":
            return "stop"
        return "continue"

    def _clarification_agent_node(self, state: RecruitingState) -> RecruitingState:
        questions = state.get("clarification_questions", [])
        return {
            "status": "needs_clarification",
            "partial_report": True,
            "human_action_required": True,
            "pause_reason": state.get("pause_reason", "JD is ambiguous"),
            "clarification_questions": questions[:3],
            "report": "# Clarification Needed\n\n" + "\n".join(
                f"- {item['question']} ({item['reason']})" for item in questions[:3]
            ),
        }

    def _resume_ingestor_node(self, state: RecruitingState) -> RecruitingState:
        candidates = self.resume_ingestor.run(
            state["resume_texts"],
            state["requirement_profile"],
            state.get("resume_sources"),
        )
        evidence_state = dict(state)
        for candidate in candidates:
            source_file = candidate.source_file or "resume"
            for skill in [*candidate.hard_skills, *candidate.soft_skills]:
                evidence_state.update(_add_evidence(
                    evidence_state,
                    candidate_id=candidate.id,
                    candidate_name=candidate.name,
                    doc_type="parsed_resume",
                    source_file=source_file,
                    field="candidate_skill",
                    text=skill,
                    confidence=max(0.0, min(1.0, candidate.parsing_quality_score / 100)),
                ))
            if candidate.years_experience is not None:
                evidence_state.update(_add_evidence(
                    evidence_state,
                    candidate_id=candidate.id,
                    candidate_name=candidate.name,
                    doc_type="parsed_resume",
                    source_file=source_file,
                    field="years_experience",
                    text=f"{candidate.years_experience:g} years",
                    confidence=max(0.0, min(1.0, candidate.parsing_quality_score / 100)),
                ))
            if candidate.education:
                evidence_state.update(_add_evidence(
                    evidence_state,
                    candidate_id=candidate.id,
                    candidate_name=candidate.name,
                    doc_type="parsed_resume",
                    source_file=source_file,
                    field="education",
                    text=candidate.education,
                    confidence=max(0.0, min(1.0, candidate.parsing_quality_score / 100)),
                ))
        return {
            "candidates": candidates,
            "candidate_names": [candidate.name for candidate in candidates],
            "evidence_records": evidence_state.get("evidence_records", []),
        }

    def _resume_quality_gate_node(self, state: RecruitingState) -> RecruitingState:
        candidates = list(state.get("candidates", []))
        findings = list(state.get("quality_findings", []))
        special_cases = list(state.get("special_cases", []))
        incomplete = list(state.get("incomplete_candidates", []))
        excluded = list(state.get("excluded_candidates", []))
        duplicates = list(state.get("duplicate_candidates", []))
        parsing_failures = list(state.get("parsing_failures", []))
        blocking_low_quality = False

        for failure in parsing_failures:
            special_cases.append({
                "type": "parsing_failure",
                "severity": "high",
                "file_name": failure.get("file_name", "unknown"),
                "message": failure.get("reason", "Resume could not be parsed."),
                "action": "exclude_candidate",
            })

        for candidate in candidates:
            quality = getattr(candidate, "parsing_quality_score", 100)
            if quality < 60:
                record = {
                    "type": "incomplete_resume",
                    "severity": "medium" if quality >= 40 else "high",
                    "candidate_id": candidate.id,
                    "candidate_name": candidate.name,
                    "message": "; ".join(getattr(candidate, "parsing_warnings", [])) or "Resume parsing quality is low.",
                    "action": "score_with_warning" if quality >= 40 else "needs_review",
                }
                incomplete.append(record)
                special_cases.append(record)
                findings.append(_quality_finding(
                    "resume_quality_gate",
                    "medium" if quality >= 40 else "high",
                    f"{candidate.name} has low parsing quality ({quality}/100).",
                    "resume_ingestor",
                    "resume_ingestor" if quality < 40 else "matcher_scorer",
                ))
                if quality < 40:
                    blocking_low_quality = True

        seen_signatures: dict[str, object] = {}
        canonical_candidates = []
        for candidate in candidates:
            normalized_name = re.sub(r"[^a-z0-9]", "", candidate.name.lower())
            skills = ",".join(sorted(skill.lower() for skill in candidate.hard_skills[:8]))
            signature = f"{normalized_name}:{skills}"
            if normalized_name and signature in seen_signatures:
                canonical = seen_signatures[signature]
                duplicates.append({
                    "canonical_candidate_id": canonical.id,
                    "duplicate_candidate_id": candidate.id,
                    "confidence": 0.93,
                    "reason": "Same normalized name and overlapping detected skill set.",
                    "action": "merged",
                })
                special_cases.append({
                    "type": "duplicate_candidate",
                    "severity": "medium",
                    "candidate_id": candidate.id,
                    "message": f"{candidate.name} appears to duplicate {canonical.name}.",
                    "action": "merged",
                })
                continue
            seen_signatures[signature] = candidate
            canonical_candidates.append(candidate)

        if not canonical_candidates:
            findings.append(_quality_finding(
                "resume_quality_gate",
                "critical",
                "No valid candidates remain after parsing and duplicate handling.",
                "resume_ingestor",
                "NEEDS_REVIEW",
            ))
            status = "failed" if parsing_failures else "needs_review"
        elif len(canonical_candidates) == 1:
            special_cases.append({
                "type": "small_candidate_pool",
                "severity": "low",
                "message": "Only one valid candidate is available; output should be treated as a fit assessment, not a comparative ranking.",
                "action": "fit_assessment_mode",
            })
            status = "partial"
        else:
            status = "partial" if parsing_failures or incomplete or duplicates else "success"

        avg_quality = (
            sum(getattr(candidate, "parsing_quality_score", 60) for candidate in canonical_candidates) / (len(canonical_candidates) * 100)
            if canonical_candidates else 0.0
        )
        quality_scores = dict(state.get("quality_scores", {}))
        quality_scores["resume_parsing_quality"] = round(avg_quality, 3)

        updates: RecruitingState = {
            "candidates": canonical_candidates,
            "candidate_names": [candidate.name for candidate in canonical_candidates],
            "quality_scores": quality_scores,
            "quality_findings": findings,
            "special_cases": special_cases,
            "incomplete_candidates": incomplete,
            "excluded_candidates": excluded,
            "duplicate_candidates": duplicates,
            "partial_report": state.get("partial_report", False) or status in {"partial", "needs_review", "failed"},
            "status": status,
        }

        if blocking_low_quality and status not in {"needs_review", "failed"}:
            updates.update(_checkpoint(
                {**state, **updates},
                stage="resume_quality_gate",
                reason="One or more resumes have very low parsing quality.",
                required_action="Review parsed candidate data before making a final hiring decision.",
                blocking=False,
            ))

        if status in {"needs_review", "failed"}:
            updates.update({
                "human_action_required": True,
                "pause_reason": "Candidate parsing quality is not sufficient for reliable scoring.",
            })
            updates.update(_checkpoint(
                {**state, **updates},
                stage="resume_quality_gate",
                reason="One or more resumes have very low parsing quality.",
                required_action="Review or correct parsed candidate data before scoring.",
                blocking=True,
            ))
        updates.update(_decision(
            state,
            from_node="resume_quality_gate",
            to_node="matcher_scorer" if canonical_candidates and status != "needs_review" else "NEEDS_REVIEW",
            decision="continue" if canonical_candidates and status != "needs_review" else "escalate",
            reason="Validated candidate completeness, parse failures, and duplicates.",
            confidence=avg_quality,
            factors_considered=["resume_quality", "parse_failures", "duplicates", "candidate_count"],
            factors={
                "resume_quality": round(avg_quality, 3),
                "parse_failures": len(parsing_failures),
                "duplicates": len(duplicates),
                "candidate_count": len(canonical_candidates),
            },
        ))
        return updates

    def _route_after_resume_quality(self, state: RecruitingState) -> str:
        policy = evaluate_route_policy(state, "resume_quality_gate")
        if state.get("status") in {"needs_review", "failed"} or policy["route"] == "ask_human":
            return "stop"
        return "continue"

    def _matcher_scorer_node(self, state: RecruitingState) -> RecruitingState:
        rp = state["requirement_profile"]
        # HITL: apply custom skill weights if recruiter provided them
        custom_weights = state.get("custom_skill_weights")
        if custom_weights:
            merged = dict(rp.skill_weights)
            learning_signals = list(state.get("learning_signals", []))
            for skill_key, new_weight in custom_weights.items():
                # Match case-insensitively
                for existing in list(merged.keys()):
                    if existing.lower() == skill_key.lower():
                        learning_signals.append({
                            "signal_id": f"learn-{len(learning_signals) + 1:03d}",
                            "event_type": "skill_weight_override",
                            "role": rp.role,
                            "skill": existing,
                            "before": merged[existing],
                            "after": max(0.0, min(1.0, float(new_weight))),
                            "created_at": _now_iso(),
                        })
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
                assumptions=getattr(rp, "assumptions", []),
                evidence=getattr(rp, "evidence", []),
            )
            state = {**state, "learning_signals": learning_signals}

        leaderboard, vector_store_status = self.matcher_scorer.run(
            state["job_description"],
            rp,
            state["candidates"],
        )
        evidence_state = dict(state)
        for entry in leaderboard:
            bd = entry.scoring_breakdown
            evidence_state.update(_add_evidence(
                evidence_state,
                candidate_id=entry.candidate.id,
                candidate_name=entry.candidate.name,
                doc_type="score_evidence",
                source_file="leaderboard",
                field="score_explanation",
                text=(
                    f"Rank {entry.rank}; final score {bd.final_score:.1f}. "
                    f"{bd.hard_skill_reason} {bd.experience_reason} {bd.education_reason}"
                ),
                confidence=state.get("quality_scores", {}).get("resume_parsing_quality", 0.8),
            ))
        return {
            "leaderboard": leaderboard,
            "vector_store_status": vector_store_status,
            "learning_signals": state.get("learning_signals", []),
            "evidence_records": evidence_state.get("evidence_records", []),
        }

    def _scoring_quality_gate_node(self, state: RecruitingState) -> RecruitingState:
        leaderboard = list(state.get("leaderboard", []))
        findings = list(state.get("quality_findings", []))
        quality_scores = dict(state.get("quality_scores", {}))
        if not leaderboard:
            findings.append(_quality_finding(
                "scoring_quality_gate",
                "critical",
                "Scoring did not produce a leaderboard.",
                "matcher_scorer",
                "NEEDS_REVIEW",
            ))
            return {
                **_decision(
                    state,
                    from_node="scoring_quality_gate",
                    to_node="NEEDS_REVIEW",
                    decision="escalate",
                    reason="No leaderboard was produced.",
                    confidence=0.95,
                    factors_considered=["candidate_count", "leaderboard_count"],
                    factors={"candidate_count": len(state.get("candidates", [])), "leaderboard_count": 0},
                ),
                **_checkpoint(
                    state,
                    stage="scoring_quality_gate",
                    reason="No candidate scores were produced.",
                    required_action="Review parsed candidates and JD requirements before rerunning scoring.",
                    blocking=True,
                ),
                "quality_findings": findings,
                "status": "needs_review",
                "partial_report": True,
                "human_action_required": True,
                "pause_reason": "No candidate scores were produced.",
            }

        scores = [entry.scoring_breakdown.final_score for entry in leaderboard]
        avg_score = sum(scores) / len(scores)
        spread = max(scores) - min(scores)
        required_skills = len(getattr(state.get("requirement_profile"), "hard_skills", []))
        reliability = 0.85
        repair: dict = {}

        if required_skills and all(score < 10 for score in scores):
            reliability = 0.45
            finding = _quality_finding(
                "scoring_quality_gate",
                "high",
                "All candidates scored below 10 despite explicit JD skills.",
                "jd_analyst",
                "jd_analyst",
            )
            findings.append(finding)
            repair = _route_back(
                state,
                from_node="scoring_quality_gate",
                to_node="jd_analyst",
                reason="All scores are near zero; JD requirements may be over-extracted or normalized poorly.",
            )
        elif len(leaderboard) > 1 and avg_score > 92 and spread < 3:
            reliability = 0.55
            findings.append(_quality_finding(
                "scoring_quality_gate",
                "medium",
                "All candidates scored extremely high with little separation.",
                "jd_analyst",
                "jd_analyst",
            ))
            repair = _route_back(
                state,
                from_node="scoring_quality_gate",
                to_node="jd_analyst",
                reason="Scores are uniformly high; JD requirements may be too broad.",
            )
        elif "chroma_unavailable" in state.get("vector_store_status", ""):
            findings.append(_quality_finding(
                "scoring_quality_gate",
                "low",
                "Semantic store unavailable; deterministic TF-IDF fallback was used.",
                "matcher_scorer",
                "interviewer_strategy",
            ))
            reliability = 0.76

        quality_scores["scoring_reliability"] = round(reliability, 3)
        if repair:
            checkpoint_update = {}
            if reliability < 0.6:
                checkpoint_update = _checkpoint(
                    {**state, **repair},
                    stage="scoring_quality_gate",
                    reason="Score distribution is suspicious.",
                    required_action="Review JD extraction and score assumptions if automated repair does not resolve it.",
                    blocking=False,
                )
            return {
                **repair,
                **checkpoint_update,
                "quality_scores": quality_scores,
                "quality_findings": findings,
                "partial_report": True,
                "status": repair.get("status", "partial"),
            }

        return {
            **_decision(
                state,
                from_node="scoring_quality_gate",
                to_node="interviewer_strategy",
                decision="continue",
                reason="Score distribution is plausible enough to continue.",
                confidence=reliability,
                factors_considered=["score_distribution", "required_skills", "semantic_retrieval"],
                factors={
                    "average_score": round(avg_score, 2),
                    "score_spread": round(spread, 2),
                    "required_skills": required_skills,
                    "vector_store_status": state.get("vector_store_status", "unknown"),
                },
            ),
            "quality_scores": quality_scores,
            "quality_findings": findings,
            "partial_report": state.get("partial_report", False) or reliability < 0.8,
            "status": "partial" if state.get("partial_report", False) or reliability < 0.8 else "success",
            "repair_plan": {},
        }

    def _route_after_scoring_quality(self, state: RecruitingState) -> str:
        policy = evaluate_route_policy(state, "scoring_quality_gate")
        if state.get("status") in {"needs_review", "failed"} or policy["route"] == "ask_human":
            return "stop"
        target = state.get("repair_plan", {}).get("target_node")
        if target == "jd_analyst":
            return "repair_jd"
        if target == "resume_ingestor":
            return "repair_resume"
        if target == "matcher_scorer":
            return "repair_scoring"
        return "continue"

    def _interviewer_strategy_node(self, state: RecruitingState) -> RecruitingState:
        guides = self.interviewer_strategy.run(
            state["requirement_profile"],
            state["leaderboard"],
        )
        evidence_state = dict(state)
        candidate_by_name = {entry.candidate.name: entry.candidate for entry in state.get("leaderboard", [])}
        for guide in guides:
            candidate = candidate_by_name.get(guide.candidate_name)
            questions = [*guide.technical_questions[:3], *guide.behavioral_questions[:2]]
            evidence_state.update(_add_evidence(
                evidence_state,
                candidate_id=getattr(candidate, "id", ""),
                candidate_name=guide.candidate_name,
                doc_type="interview_guide",
                source_file="interviewer_guides",
                field="interview_questions",
                text="\n".join(questions),
                confidence=0.86,
            ))
        return {
            "interviewer_guides": guides,
            "evidence_records": evidence_state.get("evidence_records", []),
        }

    def _reporter_node(self, state: RecruitingState) -> RecruitingState:
        report = self.reporter.run(
            state["requirement_profile"],
            state["leaderboard"],
            state["interviewer_guides"],
            state["vector_store_status"],
        )
        if state.get("assumptions"):
            report += "\n\n## Assumptions Used\n" + "\n".join(f"- {item}" for item in state["assumptions"])
        if state.get("parsing_failures"):
            report += "\n\n## Parse Failures\n" + "\n".join(
                f"- {item.get('file_name', 'unknown')}: {item.get('reason', 'Unable to parse')}"
                for item in state["parsing_failures"]
            )
        if state.get("duplicate_candidates"):
            report += "\n\n## Duplicate Candidates\n" + "\n".join(
                f"- {item['duplicate_candidate_id']} merged into {item['canonical_candidate_id']}: {item['reason']}"
                for item in state["duplicate_candidates"]
            )
        if state.get("quality_findings"):
            report += "\n\n## Quality Findings\n" + "\n".join(
                f"- [{item['severity']}] {item['finding']}"
                for item in state["quality_findings"]
            )
        evidence_state = dict(state)
        evidence_state.update(_add_evidence(
            evidence_state,
            doc_type="report",
            source_file="final_report",
            field="report_summary",
            text=report[:1200],
            confidence=0.86,
        ))
        return {"report": report, "evidence_records": evidence_state.get("evidence_records", [])}

    def _report_quality_gate_node(self, state: RecruitingState) -> RecruitingState:
        report = state.get("report", "")
        findings = list(state.get("quality_findings", []))
        quality_scores = dict(state.get("quality_scores", {}))
        has_leaderboard = bool(state.get("leaderboard"))
        grounded = bool(report and (not has_leaderboard or all(entry.candidate.name in report for entry in state["leaderboard"][:3])))
        report_quality = 0.9 if grounded else 0.55
        quality_scores["report_grounding_quality"] = report_quality

        base_scores = [
            quality_scores.get("jd_extraction_quality", 0.75),
            quality_scores.get("resume_parsing_quality", 0.75),
            quality_scores.get("scoring_reliability", 0.75),
            report_quality,
        ]
        quality_scores["overall_workflow_confidence"] = round(sum(base_scores) / len(base_scores), 3)

        if not grounded:
            findings.append(_quality_finding(
                "report_quality_gate",
                "medium",
                "Report does not reference available leaderboard evidence consistently.",
                "reporter",
                "reporter",
            ))
            repair = _route_back(
                state,
                from_node="report_quality_gate",
                to_node="reporter",
                reason="Regenerate report with candidate evidence and quality findings included.",
            )
            return {
                **repair,
                **_checkpoint(
                    {**state, **repair},
                    stage="report_quality_gate",
                    reason="Report could not be grounded in candidate evidence.",
                    required_action="Review the report if regeneration does not cite candidate evidence.",
                    blocking=False,
                ),
                "quality_scores": quality_scores,
                "quality_findings": findings,
                "partial_report": True,
                "status": repair.get("status", "partial"),
            }

        final_status = state.get("status", "success")
        if final_status == "running":
            final_status = "partial" if state.get("partial_report") else "success"
        return {
            **_decision(
                state,
                from_node="report_quality_gate",
                to_node="END",
                decision="complete",
                reason="Report is grounded in available workflow evidence.",
                confidence=report_quality,
                factors_considered=["report_grounding", "jd_quality", "resume_quality", "scoring_reliability"],
                factors={
                    "report_grounding": report_quality,
                    "jd_quality": quality_scores.get("jd_extraction_quality"),
                    "resume_quality": quality_scores.get("resume_parsing_quality"),
                    "scoring_reliability": quality_scores.get("scoring_reliability"),
                },
            ),
            "quality_scores": quality_scores,
            "quality_findings": findings,
            "status": final_status,
            "repair_plan": {},
        }

    def _route_after_report_quality(self, state: RecruitingState) -> str:
        policy = evaluate_route_policy(state, "report_quality_gate")
        if state.get("status") in {"needs_review", "failed"} or policy["route"] == "ask_human":
            return "stop"
        return "repair_report" if state.get("repair_plan", {}).get("target_node") == "reporter" else "stop"


def run_recruiting_workflow(
    job_description: str,
    resume_texts: list[str],
    custom_skill_weights: dict[str, float] | None = None,
    clarification_answers: dict[str, str] | None = None,
    session_id: str | None = None,
    initial_parsing_failures: list[dict] | None = None,
    resume_sources: list[str] | None = None,
) -> WorkflowResult:
    """Convenience function for callers that do not need to manage agent instances."""

    return RecruitingWorkflow().run(
        job_description,
        resume_texts,
        custom_skill_weights,
        clarification_answers=clarification_answers,
        session_id=session_id,
        initial_parsing_failures=initial_parsing_failures,
        resume_sources=resume_sources,
    )


def _compact_text_length(text: str) -> int:
    return len(re.sub(r"\s+", "", text))


def _is_readable_resume_text(text: str) -> bool:
    return _compact_text_length(text) >= 40


def _ocr_image_file(file_path: Path) -> str:
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Install Pillow to OCR image resumes") from exc
    try:
        import pytesseract
    except ImportError as exc:
        raise RuntimeError("Install pytesseract to OCR image resumes") from exc

    _configure_tesseract(pytesseract)
    try:
        with Image.open(str(file_path)) as image:
            return pytesseract.image_to_string(image)
    except getattr(pytesseract, "TesseractNotFoundError", RuntimeError) as exc:
        raise RuntimeError("Install the Tesseract OCR engine to OCR image resumes") from exc


def _ocr_pdf_file(file_path: Path) -> str:
    try:
        import fitz
    except ImportError as exc:
        raise RuntimeError("Install PyMuPDF to OCR scanned PDF resumes") from exc
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Install Pillow to OCR scanned PDF resumes") from exc
    try:
        import pytesseract
    except ImportError as exc:
        raise RuntimeError("Install pytesseract to OCR scanned PDF resumes") from exc

    _configure_tesseract(pytesseract)
    page_texts: list[str] = []
    document = fitz.open(str(file_path))
    try:
        matrix = fitz.Matrix(2, 2)
        for page in document:
            pixmap = page.get_pixmap(matrix=matrix, alpha=False)
            with Image.open(io.BytesIO(pixmap.tobytes("png"))) as image:
                try:
                    page_texts.append(pytesseract.image_to_string(image))
                except getattr(pytesseract, "TesseractNotFoundError", RuntimeError) as exc:
                    raise RuntimeError("Install the Tesseract OCR engine to OCR scanned PDF resumes") from exc
    finally:
        document.close()
    return "\n".join(page_texts)


def read_resume_file(path: str | Path) -> str:
    """Read TXT/PDF/DOCX resumes with optional parser dependencies.

    TXT files work with the standard library. PDF and DOCX parsing use optional
    packages if present: pypdf for PDF, python-docx for DOCX. Image resumes and
    scanned PDFs can fall back to OCR with PyMuPDF, Pillow, pytesseract, and the
    Tesseract OCR engine installed.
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
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        return text if _is_readable_resume_text(text) else _ocr_pdf_file(file_path)
    if suffix == ".docx":
        try:
            from docx import Document
        except ImportError as exc:
            raise RuntimeError("Install python-docx to parse DOCX resumes") from exc
        document = Document(str(file_path))
        return "\n".join(paragraph.text for paragraph in document.paragraphs)
    if suffix in {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".webp"}:
        return _ocr_image_file(file_path)
    raise ValueError(f"Unsupported resume file type: {suffix}")
