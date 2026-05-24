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
    args = parser.parse_args()

    job_description = Path(args.jd).read_text(encoding="utf-8")
    resume_texts = [read_resume_file(path) for path in args.resume]
    result = RecruitingWorkflow().run(job_description, resume_texts)

    if args.json:
        print(json.dumps(result.to_dict(), indent=2))
    else:
        print(result.report)


if __name__ == "__main__":
    main()
