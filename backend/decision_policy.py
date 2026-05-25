"""Multi-factor routing policy for the recruitment workflow."""

from __future__ import annotations

from typing import Any


def evaluate_route_policy(state: dict[str, Any], stage: str) -> dict[str, Any]:
    """Return a route recommendation based on workflow quality and risk signals."""

    quality_scores = state.get("quality_scores", {}) or {}
    findings = state.get("quality_findings", []) or []
    errors = state.get("errors", []) or []
    repair_counts = state.get("repair_counts", {}) or {}
    confidence_scores = state.get("confidence_scores", {}) or {}
    human_overrides = bool(state.get("custom_skill_weights") or state.get("clarification_answers"))
    critical_findings = [item for item in findings if item.get("severity") == "critical"]
    high_findings = [item for item in findings if item.get("severity") == "high"]
    status = state.get("status", "running")

    factors = {
        "jd_quality": quality_scores.get("jd_extraction_quality"),
        "resume_quality": quality_scores.get("resume_parsing_quality"),
        "scoring_reliability": quality_scores.get("scoring_reliability"),
        "report_grounding": quality_scores.get("report_grounding_quality"),
        "node_confidence": confidence_scores,
        "repair_budget_remaining": sum(repair_counts.values()) < 3,
        "critical_findings": len(critical_findings),
        "high_findings": len(high_findings),
        "workflow_errors": len(errors),
        "human_overrides": human_overrides,
    }

    if status in {"needs_clarification", "needs_review", "failed"}:
        return {
            "route": "ask_human",
            "confidence": 0.9,
            "factors": factors,
            "reason": state.get("pause_reason") or "Workflow status requires human review.",
        }

    if critical_findings:
        return {
            "route": "ask_human",
            "confidence": 0.92,
            "factors": factors,
            "reason": "A critical quality finding could affect hiring reliability.",
        }

    if errors and not factors["repair_budget_remaining"]:
        return {
            "route": "ask_human",
            "confidence": 0.86,
            "factors": factors,
            "reason": "Errors remain after the available repair budget was used.",
        }

    if errors or high_findings:
        return {
            "route": "repair",
            "confidence": 0.78,
            "factors": factors,
            "reason": "High-impact issues are present but automated repair is still available.",
        }

    if stage == "scoring_quality_gate" and quality_scores.get("scoring_reliability", 1.0) < 0.7:
        return {
            "route": "repair",
            "confidence": 0.74,
            "factors": factors,
            "reason": "Score distribution reliability is below the autonomous continuation threshold.",
        }

    if stage == "report_quality_gate" and quality_scores.get("report_grounding_quality", 1.0) < 0.7:
        return {
            "route": "repair",
            "confidence": 0.74,
            "factors": factors,
            "reason": "Report grounding is below the autonomous continuation threshold.",
        }

    return {
        "route": "continue",
        "confidence": 0.86,
        "factors": factors,
        "reason": "Quality is sufficient and no critical risks were found.",
    }
