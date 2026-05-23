"""Regression tests for the Python recruitment workflow."""

from __future__ import annotations

import unittest

from backend import run_recruiting_workflow


class RecruitingWorkflowTests(unittest.TestCase):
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
        self.assertGreaterEqual(top.scoring_breakdown.hard_skill_score, 1.0)
        self.assertGreaterEqual(top.scoring_breakdown.soft_skill_score, 1.0)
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


if __name__ == "__main__":
    unittest.main()
