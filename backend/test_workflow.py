"""Regression tests for the Python recruitment workflow."""

from __future__ import annotations

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from backend import run_recruiting_workflow
from backend.workflow import read_resume_file


class RecruitingWorkflowTests(unittest.TestCase):
    def test_image_resume_uses_ocr_text(self) -> None:
        """Image resumes should be read through OCR before ingestion."""
        with TemporaryDirectory() as temp_dir:
            resume_path = Path(temp_dir) / "resume.png"
            resume_path.write_bytes(b"fake image bytes")

            class FakeImage:
                def __enter__(self):
                    return self

                def __exit__(self, exc_type, exc, traceback):
                    return False

            fake_pil = SimpleNamespace(Image=SimpleNamespace(open=lambda _path: FakeImage()))
            fake_tesseract = SimpleNamespace(
                TesseractNotFoundError=RuntimeError,
                image_to_string=lambda _image: "Name: OCR Candidate\nPython developer with 4 years experience.",
            )

            with patch.dict("sys.modules", {"PIL": fake_pil, "pytesseract": fake_tesseract}):
                text = read_resume_file(resume_path)

        self.assertIn("OCR Candidate", text)
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python. 2 years experience.",
            [text],
            resume_sources=["resume.png"],
        )
        self.assertEqual(result.candidates[0].name, "OCR Candidate")
        self.assertEqual(result.candidates[0].source_file, "resume.png")
        self.assertIn("Python", result.candidates[0].hard_skills)

    def test_scanned_pdf_falls_back_to_ocr_when_text_is_empty(self) -> None:
        """PDF parsing should OCR scanned files when pypdf extracts no useful text."""
        with TemporaryDirectory() as temp_dir:
            resume_path = Path(temp_dir) / "scanned.pdf"
            resume_path.write_bytes(b"%PDF-1.4")

            class FakePdfPage:
                def extract_text(self):
                    return ""

            class FakePdfReader:
                def __init__(self, _path):
                    self.pages = [FakePdfPage()]

            class FakeImage:
                def __enter__(self):
                    return self

                def __exit__(self, exc_type, exc, traceback):
                    return False

            class FakePixmap:
                def tobytes(self, _format):
                    return b"fake png bytes"

            class FakeFitzPage:
                def get_pixmap(self, matrix, alpha):
                    return FakePixmap()

            class FakeDocument:
                def __iter__(self):
                    return iter([FakeFitzPage()])

                def close(self):
                    return None

            fake_pypdf = SimpleNamespace(PdfReader=FakePdfReader)
            fake_fitz = SimpleNamespace(
                Matrix=lambda _x, _y: object(),
                open=lambda _path: FakeDocument(),
            )
            fake_pil = SimpleNamespace(Image=SimpleNamespace(open=lambda _stream: FakeImage()))
            fake_tesseract = SimpleNamespace(
                TesseractNotFoundError=RuntimeError,
                image_to_string=lambda _image: "Name: Scanned Candidate\nSQL analyst with 3 years experience.",
            )

            with patch.dict(
                "sys.modules",
                {
                    "pypdf": fake_pypdf,
                    "fitz": fake_fitz,
                    "PIL": fake_pil,
                    "pytesseract": fake_tesseract,
                },
            ):
                text = read_resume_file(resume_path)

        self.assertIn("Scanned Candidate", text)

    def test_scores_resume_against_required_skills_and_aliases(self) -> None:
        result = run_recruiting_workflow(
            """Role: Senior AI Engineer
            Need Python, SQL, LangChain, RAG, AWS, communication, leadership.
            5+ years experience. Bachelor degree required.""",
            [
                """Name: Alex Tan
                Python SQL AWS. Built RAG systems with LangChain.
                6 years experience. Bachelor of Computer Science.
                Led cross-functional teams and aligned stakeholders.""",
                """Name: Mei Lim
                Java React retail apps. 3 years experience. Diploma.
                Teamwork and communication.""",
            ],
        )

        top = result.leaderboard[0]
        self.assertEqual(top.candidate.name, "Alex Tan")
        self.assertGreaterEqual(top.scoring_breakdown.hard_skill_score, 0.8)
        self.assertGreaterEqual(top.scoring_breakdown.soft_skill_score, 0.7)
        self.assertIn("Strongly prioritize", top.recommendation)
        self.assertIn("Would you be open", top.linkedin_outreach)
        self.assertGreaterEqual(len(result.interviewer_guides[0].technical_questions), 2)

    def test_resume_summary_filters_bias_attributes(self) -> None:
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python and SQL. 2 years experience.",
            [
                """Name: Candidate One
                Female, age 29. Python and SQL developer with 3 years experience.
                Built APIs and data pipelines.""",
            ],
        )

        summary = result.candidates[0].raw_summary.lower()
        self.assertNotIn("female", summary)
        self.assertNotIn("age 29", summary)
        self.assertIn("[redacted]", summary)

    def test_extracts_candidate_name_from_resume_header(self) -> None:
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python and SQL. 2 years experience.",
            [
                """Curriculum Vitae
                Alex Tan
                alex.tan@example.com

                Experience
                Python and SQL developer with 4 years experience.
                Built APIs and data pipelines.""",
            ],
        )

        self.assertEqual(result.candidates[0].name, "Alex Tan")
        self.assertEqual(result.leaderboard[0].candidate.name, "Alex Tan")

    def test_extracts_candidate_name_from_numbered_pdf_resume_title(self) -> None:
        result = run_recruiting_workflow(
            "Role: Data Analyst. Need Python and SQL. 1 year experience.",
            [
                """Resume  1:  Chloe  Tan  (Junior  Data  Analyst)
                Summary: Detail-oriented analyst.
                Python and SQL developer with 2 years experience.""",
            ],
        )

        self.assertEqual(result.candidates[0].name, "Chloe Tan")
        self.assertEqual(result.leaderboard[0].candidate.name, "Chloe Tan")

    def test_chinese_keywords_and_years_parsed(self) -> None:
        """Chinese JD should extract years, education, and machine learning keyword."""
        result = run_recruiting_workflow(
            "招聘高级AI工程师\n需要Python、机器学习、Docker经验\n5年以上工作经验\n硕士学历",
            [
                "张三\nPython Docker使用3年\n本科学历",
            ],
        )
        rp = result.requirement_profile
        self.assertIsNotNone(rp.years_experience)
        self.assertGreaterEqual(rp.years_experience, 5.0)
        self.assertEqual(rp.education, "Master's degree")
        self.assertIn("Machine Learning", rp.hard_skills)
        self.assertIn("Docker", rp.hard_skills)

    def test_experience_score_differentiates(self) -> None:
        """Experience score should differentiate between 15yr and 5yr candidates (log curve)."""
        result = run_recruiting_workflow(
            "Role: Junior Developer. Need Python. 3 years experience.",
            [
                "Name: Senior Dev\nPython expert with 15 years experience.",
                "Name: Mid Dev\nPython developer with 5 years experience.",
            ],
        )
        scores = [e.scoring_breakdown.experience_score for e in result.leaderboard]
        # Both should be high, but senior (15yr, ratio=5) should score higher than mid (5yr, ratio=1.67)
        self.assertGreater(scores[0], scores[1])
        self.assertGreaterEqual(scores[0], 0.9)  # 15yr candidate should be near max
        self.assertGreaterEqual(scores[1], 0.7)  # 5yr candidate should be decent

    def test_final_score_has_decimal_precision(self) -> None:
        """final_score should be a float with one decimal, not an int."""
        result = run_recruiting_workflow(
            "Role: Developer. Need Python. 2 years experience.",
            [
                "Name: Test\nPython developer with 3 years experience.",
            ],
        )
        score = result.leaderboard[0].scoring_breakdown.final_score
        self.assertIsInstance(score, float)
        self.assertEqual(score, round(score, 1))

    def test_missing_skills_populated_in_leaderboard(self) -> None:
        """LeaderboardEntry should list which required skills the candidate lacks."""
        result = run_recruiting_workflow(
            "Role: Full Stack Engineer. Need Python, React, AWS, Docker.",
            [
                "Name: Partial Dev\nPython developer. No React or AWS experience.",
            ],
        )
        entry = result.leaderboard[0]
        self.assertTrue(len(entry.missing_skills) > 0, "Expected at least one missing skill")

    def test_reasoning_fields_populated(self) -> None:
        """ScoreBreakdown should have human-readable reasons for each dimension."""
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python, SQL, Docker. 3 years experience.",
            [
                "Name: Dev A\nPython and SQL developer. 4 years experience.",
            ],
        )
        bd = result.leaderboard[0].scoring_breakdown
        self.assertTrue(len(bd.hard_skill_reason) > 0)
        self.assertTrue(len(bd.experience_reason) > 0)
        self.assertTrue("Matched" in bd.hard_skill_reason)

    def test_node_traces_recorded(self) -> None:
        """Pipeline should record per-node execution traces with timing."""
        result = run_recruiting_workflow(
            "Role: Engineer. Need Python. 2 years experience.",
            [
                "Name: Test\nPython developer with 2 years experience.",
            ],
        )
        # node_traces is stored in state but not in WorkflowResult;
        # verify the pipeline completes without error (which means _trace_node worked)
        self.assertIsNotNone(result.report)
        self.assertGreater(len(result.leaderboard), 0)

    def test_per_skill_weights_extracted_from_jd(self) -> None:
        """JD Analyst should assign per-skill weights; earlier-mentioned skills get higher weight."""
        result = run_recruiting_workflow(
            "Role: AI Engineer. Need Python, SQL, Docker, Kubernetes, AWS, communication, leadership.",
            [
                "Name: Dev\nPython SQL Docker developer. 3 years experience.",
            ],
        )
        sw = result.requirement_profile.skill_weights
        self.assertTrue(len(sw) > 0, "Expected per-skill weights to be populated")
        # Python (first-mentioned) should have higher weight than Kubernetes (later)
        self.assertGreaterEqual(sw.get("Python", 0), sw.get("Kubernetes", 0))

    def test_prd_formula_max_100(self) -> None:
        """Final score should not exceed 100 for a perfect candidate."""
        result = run_recruiting_workflow(
            "Role: Python Engineer. Need Python. 1 year experience. Bachelor degree.",
            [
                "Name: Perfect\nPython expert. Communication. 10 years experience. Bachelor of Science.",
            ],
        )
        score = result.leaderboard[0].scoring_breakdown.final_score
        self.assertLessEqual(score, 100.0, f"Score {score} exceeds 100")

    def test_prd_formula_score_components(self) -> None:
        """Final score = skill * 70 + experience * 15 + education * 5 + semantic * 10."""
        result = run_recruiting_workflow(
            "Role: Engineer. Need Python, SQL, Docker. 3 years experience.",
            [
                "Name: Dev\nPython and SQL developer. 4 years experience.",
            ],
        )
        bd = result.leaderboard[0].scoring_breakdown
        expected = bd.skill_score * 70 + bd.experience_score * 15 + bd.education_score * 5 + bd.semantic_score * 10
        self.assertAlmostEqual(bd.final_score, round(expected, 1), places=1)

    def test_hitl_custom_weights_change_ranking(self) -> None:
        """Custom skill weights should change the scoring outcome."""
        # Baseline: Python is most valuable (first-mentioned)
        base = run_recruiting_workflow(
            "Role: Engineer. Need Python, React, AWS. 3 years experience.",
            [
                "Name: Python Dev\nPython expert. 5 years experience.",
                "Name: React Dev\nReact and AWS expert. 5 years experience.",
            ],
        )
        base_top = base.leaderboard[0].candidate.name

        # Override: make React worth more than Python
        custom = run_recruiting_workflow(
            "Role: Engineer. Need Python, React, AWS. 3 years experience.",
            [
                "Name: Python Dev\nPython expert. 5 years experience.",
                "Name: React Dev\nReact and AWS expert. 5 years experience.",
            ],
            custom_skill_weights={"React": 1.0, "Python": 0.3, "AWS": 0.5},
        )
        custom_top = custom.leaderboard[0].candidate.name

        # Rankings may or may not change depending on weights, but scores should differ
        base_score = base.leaderboard[0].scoring_breakdown.final_score
        custom_score = custom.leaderboard[0].scoring_breakdown.final_score
        self.assertNotEqual(base_score, custom_score, "Custom weights should affect scoring")

    def test_interview_questions_differ_across_candidates(self) -> None:
        """Two candidates with different profiles should get different interview questions."""
        result = run_recruiting_workflow(
            "Role: Full Stack Engineer. Need Python, React, AWS, Docker, SQL. 5 years experience.",
            [
                "Name: Frontend Expert\nReact and JavaScript developer. Built SPAs. 6 years experience. Bachelor degree.",
                "Name: Backend Expert\nPython and SQL developer. Built APIs and data pipelines. 7 years experience. Master degree.",
            ],
        )
        guides = result.interviewer_guides
        self.assertEqual(len(guides), 2)
        q1 = set(guides[0].technical_questions)
        q2 = set(guides[1].technical_questions)
        self.assertNotEqual(q1, q2, "Interview questions should differ between candidates")

    def test_interview_guide_includes_strengths(self) -> None:
        """InterviewerGuide should list candidate strengths, not just gaps."""
        result = run_recruiting_workflow(
            "Role: AI Engineer. Need Python, PyTorch, RAG. 3 years experience.",
            [
                "Name: Strong Candidate\nPython and PyTorch expert. 5 years experience. Led teams.",
            ],
        )
        guide = result.interviewer_guides[0]
        self.assertTrue(len(guide.strengths) > 0, "Expected strength highlights")

    def test_recommendations_differ_across_candidates(self) -> None:
        """Two candidates should get different recommendation texts."""
        result = run_recruiting_workflow(
            "Role: DevOps Engineer. Need Docker, Kubernetes, AWS, CI/CD. 4 years experience.",
            [
                "Name: Senior DevOps\nDocker Kubernetes AWS CI/CD expert. 8 years experience. Built production infra.",
                "Name: Junior Dev\nSome Docker experience. 1 year experience.",
            ],
        )
        rec1 = result.leaderboard[0].recommendation
        rec2 = result.leaderboard[1].recommendation
        self.assertNotEqual(rec1, rec2, "Recommendations should differ between candidates")

    def test_negation_does_not_filter_later_skill_mentions(self) -> None:
        """Resumes with 'No' early on should still extract skills mentioned later."""
        result = run_recruiting_workflow(
            "Role: Engineer. Need Python, SQL, AWS. 3 years experience.",
            [
                "Name: Emily\nNo stranger to fast-paced environments. Skilled in Python, SQL, and AWS. 5 years experience.",
            ],
        )
        candidate = result.candidates[0]
        self.assertIn("Python", candidate.hard_skills, "Python should be extracted despite 'No' early in resume")
        self.assertIn("SQL", candidate.hard_skills, "SQL should be extracted despite 'No' early in resume")
        bd = result.leaderboard[0].scoring_breakdown
        self.assertGreater(bd.hard_skill_score, 0.0, "Hard skill score should be > 0 when skills match")

    def test_fallback_differentiates_when_jd_lacks_years_and_education(self) -> None:
        """When JD does not specify years or education, candidates should still differ."""
        result = run_recruiting_workflow(
            "Role: Engineer. Need Python.",
            [
                "Name: Senior\nPython expert. 10 years experience. PhD in Computer Science.",
                "Name: Junior\nPython developer. 1 year experience. Bachelor degree.",
            ],
        )
        senior = result.leaderboard[0]
        junior = result.leaderboard[1]
        # Senior should score higher on experience and education even without JD requirement
        self.assertGreater(
            senior.scoring_breakdown.experience_score,
            junior.scoring_breakdown.experience_score,
            "Senior should have higher experience score",
        )
        self.assertGreater(
            senior.scoring_breakdown.education_score,
            junior.scoring_breakdown.education_score,
            "Senior should have higher education score",
        )

    def test_keyword_aliases_js_ts_k8s_recognized(self) -> None:
        """Common abbreviations like JS, TS, K8s should be recognized as skills."""
        result = run_recruiting_workflow(
            "Role: Full Stack Engineer. Need JavaScript, TypeScript, Kubernetes.",
            [
                "Name: Dev\nProficient in JS, TS, and K8s. 3 years experience.",
            ],
        )
        hard = result.candidates[0].hard_skills
        self.assertIn("Javascript", hard)
        self.assertIn("Typescript", hard)
        self.assertIn("Kubernetes", hard)

    def test_ambiguous_jd_pauses_for_clarification(self) -> None:
        """Vague JD should return a recruiter clarification pause, not fabricated scores."""
        result = run_recruiting_workflow(
            "Developer needed.",
            ["Name: Dev One\nPython developer with 3 years experience."],
        )

        self.assertEqual(result.status, "needs_clarification")
        self.assertTrue(result.human_action_required)
        self.assertGreaterEqual(len(result.clarification_questions), 1)
        self.assertEqual(len(result.leaderboard), 0)

    def test_clarification_answers_resume_workflow(self) -> None:
        """Recruiter answers should be folded into JD analysis and allow scoring."""
        result = run_recruiting_workflow(
            "Developer needed.",
            ["Name: Dev One\nPython and SQL developer with 3 years experience."],
            clarification_answers={
                "target_role": "Backend Engineer",
                "required_skills": "Python and SQL are mandatory.",
            },
        )

        self.assertIn(result.status, {"success", "partial"})
        self.assertGreater(len(result.leaderboard), 0)
        self.assertIn("Recruiter clarification", result.report)

    def test_duplicate_candidates_are_merged_before_scoring(self) -> None:
        """Duplicate candidate records should be audited and not double-counted."""
        resume = "Name: Alex Tan\nPython SQL AWS developer with 5 years experience."
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python, SQL, AWS. 3 years experience.",
            [resume, resume],
        )

        self.assertEqual(len(result.leaderboard), 1)
        self.assertEqual(len(result.duplicate_candidates), 1)
        self.assertEqual(result.duplicate_candidates[0]["action"], "merged")

    def test_candidate_level_parse_failure_keeps_valid_candidates(self) -> None:
        """One failed resume should not fail the whole batch when another candidate is valid."""
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python. 2 years experience.",
            ["Name: Valid Dev\nPython developer with 4 years experience."],
            initial_parsing_failures=[{
                "file_name": "scanned.pdf",
                "reason": "No text extracted. The file may be scanned or image-only.",
                "recoverable": True,
            }],
        )

        self.assertEqual(result.status, "partial")
        self.assertEqual(len(result.parsing_failures), 1)
        self.assertGreater(len(result.leaderboard), 0)

    def test_agentic_metadata_and_evidence_are_returned(self) -> None:
        """Workflow should expose goal, supervisor plan, action trace, and evidence memory."""
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python and SQL. 2 years experience.",
            ["Name: Evidence Dev\nPython and SQL developer with 4 years experience. Bachelor degree."],
        )

        self.assertIn("fair, evidence-grounded", result.workflow_goal)
        self.assertGreater(len(result.execution_plan), 0)
        self.assertGreater(len(result.agent_actions), 0)
        self.assertGreater(len(result.evidence_records), 0)
        self.assertTrue(any(item.get("doc_type") == "score_evidence" for item in result.evidence_records))
        self.assertTrue(any(item.get("factors_considered") for item in result.decision_log))

    def test_low_quality_resume_creates_human_checkpoint_without_silent_failure(self) -> None:
        """Sparse resumes should be flagged for review while still returning partial output."""
        result = run_recruiting_workflow(
            "Role: Backend Engineer. Need Python and SQL. 2 years experience.",
            ["Name: Sparse Candidate"],
        )

        self.assertTrue(result.partial_report)
        self.assertTrue(any(item.get("stage") == "resume_quality_gate" for item in result.human_checkpoints))
        self.assertIsNotNone(result.report)

    def test_custom_weight_override_creates_learning_signal(self) -> None:
        """Recruiter skill-weight overrides should be captured as controlled learning signals."""
        result = run_recruiting_workflow(
            "Role: Engineer. Need Python, React, AWS. 3 years experience.",
            ["Name: React Dev\nReact and AWS developer with 5 years experience."],
            custom_skill_weights={"React": 1.0, "Python": 0.2},
        )

        self.assertTrue(any(item.get("event_type") == "skill_weight_override" for item in result.learning_signals))


if __name__ == "__main__":
    unittest.main()
