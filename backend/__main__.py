"""CLI entry point for running the recruitment workflow."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .workflow import RecruitingWorkflow, read_resume_file


def main() -> None:
    parser = argparse.ArgumentParser(description="Run recruitment agents A-E")
    parser.add_argument("--jd", required=True, help="Path to a job description text file")
    parser.add_argument("--resume", action="append", required=True, help="Path to a resume file. Repeat for multiple candidates.")
    parser.add_argument("--json", action="store_true", help="Print structured JSON instead of the markdown report")
    parser.add_argument("--session-id", help="Existing session ID when resuming a paused workflow")
    parser.add_argument("--clarification-answers", help="JSON object of recruiter clarification answers")
    parser.add_argument("--custom-skill-weights", help="JSON object of recruiter skill-weight overrides")
    args = parser.parse_args()

    job_description = Path(args.jd).read_text(encoding="utf-8")
    resume_texts = []
    parsed_resumes = []
    parsing_failures = []
    for resume_path in args.resume:
        file_name = Path(resume_path).name
        try:
            text = read_resume_file(resume_path)
            if text.strip():
                resume_texts.append(text)
                parsed_resumes.append({
                    "file_name": file_name,
                    "text": text,
                })
            else:
                parsing_failures.append({
                    "file_name": file_name,
                    "reason": "No text extracted. The file may be scanned or image-only.",
                    "recoverable": True,
                    "suggested_action": "Install OCR support or upload a text-based PDF, DOCX, or TXT version.",
                })
        except Exception as exc:
            parsing_failures.append({
                "file_name": file_name,
                "reason": str(exc),
                "recoverable": True,
                "suggested_action": "Install OCR support or upload a readable TXT, text-based PDF, or DOCX version.",
            })

    clarification_answers = json.loads(args.clarification_answers) if args.clarification_answers else None
    custom_skill_weights = json.loads(args.custom_skill_weights) if args.custom_skill_weights else None
    result = RecruitingWorkflow().run(
        job_description,
        resume_texts,
        custom_skill_weights=custom_skill_weights,
        clarification_answers=clarification_answers,
        session_id=args.session_id,
        initial_parsing_failures=parsing_failures,
        resume_sources=[item["file_name"] for item in parsed_resumes],
    )

    if args.json:
        payload = result.to_dict()
        payload["parsed_resumes"] = parsed_resumes
        print(json.dumps(payload, indent=2))
    else:
        print(result.report)


if __name__ == "__main__":
    main()
