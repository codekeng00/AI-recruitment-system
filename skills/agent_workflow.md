# 1. Core Architecture Design

This architecture follows a **"Task Decomposition ➔ Pipeline Processing ➔ Comprehensive Evaluation"** model, powered by five core specialized agents:

## A. JD Analyst Agent (Job Description Expert)
* **Input:** Raw Job Description (JD) text.
* **Tasks:** Extract core hard skills (e.g., Python, SQL), soft skills (e.g., communication, leadership), years of experience, educational background, and industry-specific keywords.
* **Output:** A structured JSON `Requirement_Profile` with dynamically assigned weights for each dimension based on business priority.

## B. Resume Ingestor Agent (Parsing Expert)
* **Input:** Candidate resume pool (PDF, DOCX, or raw text format).
* **Tasks:** Use OCR or advanced document parsing to extract historical career data and map it into a standardized `Skill_Matrix` that aligns perfectly with the `Requirement_Profile`.
* **Output:** A structured candidate database featuring normalized skill sets, structured project summaries, and historical seniority levels.

## C. Matcher & Scorer Agent (Evaluation Expert)
* **Input:** The structured `Requirement_Profile` + Candidate Database.
* **Tasks:** Execute dual-layer matching algorithms:
    * **Semantic Matching:** Use a Vector Database to calculate embedding similarities between the JD expectations and the candidate's actual experience.
    * **Logical Scoring:** Perform weighted-sum calculations on hard constraints to generate a final `Matching_Score`.
* **Output:** A ranked Candidate Leaderboard.

## D. Interviewer Strategy Agent (Tailored Assessment Expert)
* **Input:** Targeted candidate resume + Their individual scoring breakdown.
* **Tasks:** Identify the candidate's specific skill gaps or potential blind spots, and generate customized technical and behavioral interview questions to probe those areas.
* **Output:** A personalized "Interviewer Guide" document.

## E. Reporter Agent (Aggregation Expert)
* **Input:** Consolidated outputs from all preceding agents.
* **Tasks:** Aggregate the scattered metrics, scores, and interview strategies into a clean, intuitive, and executive-ready recruitment analysis report.
* **Output:** Final Hiring Manager Report.

---

# 2. Workflow Orchestration

The logic flows sequentially through a pipeline where data is structured, compared, and then contextualized for human review:


``` mermaid

graph TD
    JD[Raw Job Description] --> A[A. JD Analyst Agent]
    Resumes[Resume Pool] --> B[B. Resume Ingestor Agent]
    A --> C[C. Matcher & Scorer Agent]
    B --> C
    C --> D[D. Interviewer Strategy Agent]
    C --> E[E. Reporter Agent]
    D --> E
    E --> Final[Final Talent Match Report]

```
