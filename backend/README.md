# Python Recruitment Backend

This package implements the five-agent workflow from `skills/agent_workflow.md`.

## Modules

- A. `JDAnalystAgent`: extracts a weighted `RequirementProfile` from a raw job description.
- B. `ResumeIngestorAgent`: parses resume text into normalized `CandidateProfile` records.
- C. `MatcherScorerAgent`: combines semantic token similarity with weighted logical scoring.
- D. `InterviewerStrategyAgent`: generates targeted technical and behavioral questions.
- E. `ReporterAgent`: aggregates all outputs into the final hiring manager report.

## Usage

```bash
py -m backend --jd path/to/jd.txt --resume path/to/resume1.txt --resume path/to/resume2.txt
```

For structured output:

```bash
py -m backend --jd path/to/jd.txt --resume path/to/resume.txt --json
```

In Python:

```python
from backend import run_recruiting_workflow

result = run_recruiting_workflow(job_description, resume_texts)
print(result.report)
```

TXT files work with the standard library. PDF and DOCX resume parsing are supported when optional packages are installed: `pypdf` and `python-docx`.
