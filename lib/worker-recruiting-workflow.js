const HARD_SKILLS = [
  "python", "sql", "javascript", "typescript", "java", "c++", "c#", "go", "rust",
  "react", "vue", "angular", "next.js", "node.js", "express", "fastapi", "django",
  "flask", "spring boot", "html", "css", "tailwind", "graphql", "rest", "api",
  "aws", "azure", "gcp", "docker", "kubernetes", "terraform", "linux", "postgresql",
  "mysql", "mongodb", "redis", "elasticsearch", "pandas", "numpy", "pytorch",
  "tensorflow", "scikit-learn", "nlp", "computer vision", "langchain", "llm", "rag",
  "machine learning", "data engineering", "system design", "distributed systems",
  "microservices", "etl", "ci/cd", "git", "kafka",
]

const SOFT_SKILLS = [
  "communication", "leadership", "collaboration", "teamwork", "stakeholder management",
  "mentoring", "problem solving", "ownership", "adaptability", "presentation",
  "analytical thinking", "critical thinking", "decision making", "time management",
]

const ALIASES = {
  javascript: ["js", "ecmascript"],
  typescript: ["ts"],
  kubernetes: ["k8s"],
  postgresql: ["postgres"],
  "machine learning": ["ml", "deep learning"],
  "ci/cd": ["continuous integration", "continuous deployment"],
  communication: ["communicated", "stakeholder", "presentation"],
  leadership: ["led", "managed", "mentored", "lead"],
  collaboration: ["collaborated", "cross-functional", "partnered"],
  "problem solving": ["debugged", "resolved", "troubleshot"],
}

function containsTerm(text, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(^|[^a-z0-9+#])${escaped}([^a-z0-9+#]|$)`, "i").test(text)
}

function findSkills(text, skills) {
  return skills.filter(skill => [skill, ...(ALIASES[skill] ?? [])].some(term => containsTerm(text, term)))
}

function extractYears(text) {
  const matches = [...text.matchAll(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs)/gi)]
  return matches.length ? Math.max(...matches.map(match => Number(match[1]))) : null
}

function extractEducation(text) {
  if (/\b(ph\.?d|doctorate)\b/i.test(text)) return "PhD"
  if (/\b(master'?s?|mba|m\.sc)\b/i.test(text)) return "Master's degree"
  if (/\b(bachelor'?s?|b\.sc|b\.eng)\b/i.test(text)) return "Bachelor's degree"
  if (/\b(diploma|associate'?s?)\b/i.test(text)) return "Diploma"
  return null
}

function extractName(text, index) {
  const lines = text.split(/\r?\n/).map(line => line.replace(/^#+\s*/, "").trim()).filter(Boolean)
  const labelled = text.match(/(?:^|\n)\s*#{0,6}\s*(?:resume\s*\d*|name|candidate)\s*[:\-]\s*([A-Z][^\n,;]{2,60})/i)?.[1]?.trim()
  if (labelled) return labelled.replace(/\s*\([^)]*\)\s*$/, "").trim()
  const first = lines.find(line =>
    line.length >= 3 &&
    line.length <= 60 &&
    /^[A-Za-z][A-Za-z .'-]+$/.test(line) &&
    !/^(metadata|contents|page\s+\d+)$/i.test(line) &&
    !/\b(resume|curriculum|profile|summary|experience)\b/i.test(line))
  return first || `Candidate ${index + 1}`
}

function extractProjects(text) {
  return text
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*#\s]+/, "").trim())
    .filter(line => line.length > 40 && /\b(built|developed|implemented|designed|led|created|improved)\b/i.test(line))
    .slice(0, 4)
}

function profileRequirement(jobDescription) {
  const hardSkills = findSkills(jobDescription, HARD_SKILLS)
  const softSkills = findSkills(jobDescription, SOFT_SKILLS)
  const role = jobDescription.match(/(?:role|position|title)\s*[:\-]\s*([^\n.]+)/i)?.[1]?.trim() ||
    jobDescription.split(/\r?\n/).find(line => line.trim().length > 3 && line.trim().length < 90)?.trim() ||
    "Open position"
  return {
    role,
    hard_skills: hardSkills,
    soft_skills: softSkills,
    years_experience: extractYears(jobDescription),
    education: extractEducation(jobDescription),
    industry_keywords: [],
    assumptions: hardSkills.length ? [] : ["No explicit technical skills were detected in the job description."],
  }
}

function profileCandidate(text, index, sourceFile) {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? ""
  const phone = text.match(/(?:\+?\d[\d\s().-]{7,}\d)/)?.[0]?.trim() ?? ""
  const linkedin = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9%._~/-]+/i)?.[0] ?? ""
  const hardSkills = findSkills(text, HARD_SKILLS)
  const softSkills = findSkills(text, SOFT_SKILLS)
  return {
    id: `candidate-${index + 1}`,
    name: extractName(text, index),
    email,
    phone,
    linkedin_url: linkedin,
    years_experience: extractYears(text),
    education: extractEducation(text),
    hard_skills: hardSkills,
    soft_skills: softSkills,
    project_summaries: extractProjects(text),
    seniority_level: /\b(principal|staff|director|head)\b/i.test(text) ? "Lead" :
      /\b(senior|lead)\b/i.test(text) ? "Senior" : /\b(junior|intern|graduate)\b/i.test(text) ? "Junior" : "Professional",
    raw_summary: text.slice(0, 12000),
    parsing_quality_score: Math.min(1, 0.45 + (email ? 0.1 : 0) + (hardSkills.length * 0.04)),
    parsing_warnings: text.length < 150 ? ["Resume text is unusually short."] : [],
    source_file: sourceFile,
  }
}

function scoreCandidate(requirement, candidate) {
  const requiredHard = requirement.hard_skills ?? []
  const requiredSoft = requirement.soft_skills ?? []
  const matchedHard = requiredHard.filter(skill => candidate.hard_skills.includes(skill))
  const matchedSoft = requiredSoft.filter(skill => candidate.soft_skills.includes(skill))
  const missing = [...requiredHard.filter(skill => !candidate.hard_skills.includes(skill)), ...requiredSoft.filter(skill => !candidate.soft_skills.includes(skill))]
  const hardScore = requiredHard.length ? matchedHard.length / requiredHard.length : Math.min(1, candidate.hard_skills.length / 8)
  const softScore = requiredSoft.length ? matchedSoft.length / requiredSoft.length : Math.min(1, candidate.soft_skills.length / 4)
  const requiredYears = requirement.years_experience ?? 0
  const experienceScore = requiredYears
    ? Math.min(1, (candidate.years_experience ?? 0) / requiredYears)
    : Math.min(1, 0.35 + (candidate.years_experience ?? 0) / 12)
  const educationOrder = { "Diploma": 1, "Bachelor's degree": 2, "Master's degree": 3, "PhD": 4 }
  const requiredEducation = educationOrder[requirement.education] ?? 0
  const candidateEducation = educationOrder[candidate.education] ?? 0
  const educationScore = requiredEducation ? Math.min(1, candidateEducation / requiredEducation) : candidateEducation ? 0.75 : 0.35
  const semanticScore = (hardScore * 0.8) + (softScore * 0.2)
  const finalScore = (hardScore * 55) + (softScore * 15) + (experienceScore * 15) + (educationScore * 5) + (semanticScore * 10)
  return {
    hardSkillScore: Number(hardScore.toFixed(4)),
    softSkillScore: Number(softScore.toFixed(4)),
    experienceScore: Number(experienceScore.toFixed(4)),
    educationScore: Number(educationScore.toFixed(4)),
    semanticScore: Number(semanticScore.toFixed(4)),
    finalScore: Number(finalScore.toFixed(1)),
    matchedSkills: [...matchedHard, ...matchedSoft],
    missingSkillsDetail: missing,
    hardSkillReason: `Matched ${matchedHard.length}/${requiredHard.length || "unspecified"} required hard skills.`,
    softSkillReason: `Matched ${matchedSoft.length}/${requiredSoft.length || "unspecified"} required soft skills.`,
    experienceReason: `${candidate.years_experience ?? "Unknown"} years versus ${requirement.years_experience ?? "unspecified"} required.`,
    educationReason: `${candidate.education ?? "Not detected"} versus ${requirement.education ?? "unspecified"} required.`,
    semanticReason: "Keyword and evidence overlap between the resume and job description.",
  }
}

function interviewerGuide(candidate, requirement) {
  const missing = candidate.scoring_breakdown.missingSkillsDetail ?? []
  const matched = candidate.scoring_breakdown.matchedSkills ?? []
  return {
    candidate_name: candidate.name,
    gaps: missing,
    technical_questions: [
      ...matched.slice(0, 2).map(skill => `Describe a production project where you used ${skill}. What trade-offs did you make?`),
      ...missing.slice(0, 2).map(skill => `This role uses ${skill}. How would you approach becoming productive with it?`),
    ].slice(0, 4),
    behavioral_questions: [
      `Tell us about a difficult problem you owned and how you communicated progress.`,
      `Describe a disagreement with a stakeholder and how you resolved it.`,
      `Why does the ${requirement.role} role fit your next career step?`,
    ],
  }
}

function reportFor(requirement, leaderboard) {
  const lines = [
    `# Recruitment Analysis: ${requirement.role}`,
    "",
    `Required hard skills: ${requirement.hard_skills.join(", ") || "Not explicitly stated"}`,
    `Required experience: ${requirement.years_experience ?? "Not explicitly stated"}`,
    "",
    "## Ranked candidates",
  ]
  leaderboard.forEach(candidate => {
    lines.push(
      `${candidate.rank}. ${candidate.name} - ${candidate.scoring_breakdown.finalScore}/100`,
      `   Matched: ${candidate.scoring_breakdown.matchedSkills.join(", ") || "No explicit matches"}`,
      `   Gaps: ${candidate.missing_skills.join(", ") || "No explicit gaps detected"}`,
    )
  })
  if (leaderboard[0]) lines.push("", `Top recommendation: ${leaderboard[0].name}, based on the strongest evidence match to the stated requirements.`)
  return lines.join("\n")
}

export function runRecruitingWorkflowData(jobDescription, resumes) {
  const requirement = profileRequirement(jobDescription)
  const candidates = resumes.map((resume, index) => profileCandidate(resume.text, index, resume.name))
  const leaderboard = candidates
    .map(candidate => {
      const scoring = scoreCandidate(requirement, candidate)
      return {
        ...candidate,
        scoring_breakdown: scoring,
        match_evidence: [
          scoring.hardSkillReason,
          scoring.experienceReason,
          ...(candidate.project_summaries.slice(0, 2)),
        ],
        missing_skills: scoring.missingSkillsDetail,
        recommendation: scoring.finalScore >= 75 ? "Strong match" : scoring.finalScore >= 55 ? "Potential match" : "Review carefully",
      }
    })
    .sort((left, right) => right.scoring_breakdown.finalScore - left.scoring_breakdown.finalScore)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }))

  const rankedById = new Map(leaderboard.map(candidate => [candidate.id, candidate]))
  const enrichedCandidates = candidates.map(candidate => rankedById.get(candidate.id))
  const interviewerGuides = leaderboard.slice(0, 5).map(candidate => interviewerGuide(candidate, requirement))
  return {
    status: "completed",
    requirement_profile: requirement,
    candidates: enrichedCandidates,
    leaderboard,
    interviewer_guides: interviewerGuides,
    report: reportFor(requirement, leaderboard),
    parsed_resumes: resumes.map(resume => ({ file_name: resume.name, text: resume.text })),
    vector_store_status: "d1_keyword_evidence",
    confidence_scores: Object.fromEntries(leaderboard.map(candidate => [candidate.id, candidate.parsing_quality_score])),
    errors: [],
  }
}
