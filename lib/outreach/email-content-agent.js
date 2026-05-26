function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim()
}

function recruiterName() {
  return process.env.OUTREACH_RECRUITER_NAME || "Recruitment Team"
}

function roleName(requirementProfile) {
  return cleanText(requirementProfile?.role) || "the role"
}

function compactRoleName(requirementProfile) {
  const role = roleName(requirementProfile)
  return role.length > 64 ? `${role.slice(0, 61).trim()}...` : role
}

function uniqueList(items, limit = 4) {
  const seen = new Set()
  const result = []
  for (const item of items) {
    const text = cleanText(item)
    const key = text.toLowerCase()
    if (!text || seen.has(key)) continue
    seen.add(key)
    result.push(text)
    if (result.length >= limit) break
  }
  return result
}

function candidateStrengths(candidate, rankingEntry) {
  return uniqueList([
    ...(rankingEntry?.match_evidence ?? []),
    ...(candidate?.match_evidence ?? []),
    ...(candidate?.project_summaries ?? []),
    ...(candidate?.hard_skills ?? []),
    ...(rankingEntry?.scoring_breakdown?.matchedSkills ?? []),
    ...(candidate?.scoring_breakdown?.matchedSkills ?? []),
  ], 3)
}

function seniorityLine(candidate) {
  const years = candidate?.years_experience
  const seniority = cleanText(candidate?.seniority_level)
  if (years && seniority) return `${seniority} profile with about ${years} years of experience`
  if (years) return `about ${years} years of experience`
  if (seniority) return `${seniority} profile`
  return ""
}

function phoneCallInstruction(phoneCallUrl) {
  if (phoneCallUrl) {
    return [
      "Please choose a suitable phone call slot here:",
      phoneCallUrl,
    ]
  }

  return [
    "Please reply with a few suitable times for a short phone call.",
  ]
}

export async function composeCandidateEmailContent({
  candidate,
  rankingEntry,
  requirementProfile,
  phoneCallUrl,
  technicalAssessmentRequired,
  retrievedMemory = [],
}) {
  const role = roleName(requirementProfile)
  const subjectRole = compactRoleName(requirementProfile)
  const name = cleanText(candidate?.name) || "there"
  const strengths = candidateStrengths(candidate, rankingEntry)
  const seniority = seniorityLine(candidate)
  const situation = technicalAssessmentRequired ? "technical_role_phone_briefing" : "phone_briefing"
  const subject = `Phone call job briefing: ${subjectRole}`
  const body = [
    `Hi ${name},`,
    "",
    `Thank you for your interest in the ${role} opportunity.`,
    "",
  ]

  if (strengths.length) {
    body.push(
      `Your background looks relevant based on ${strengths.join("; ")}.`,
      "",
    )
  } else if (seniority) {
    body.push(
      `Your ${seniority} looks relevant for this opportunity.`,
      "",
    )
  }

  body.push(
    "We would like to invite you to a phone call interview for a job briefing and initial discussion.",
    "",
    ...phoneCallInstruction(cleanText(phoneCallUrl)),
    "",
    "Regards,",
    recruiterName(),
  )

  return {
    message_type: "phone_briefing",
    subject,
    text: body.join("\n"),
    content_agent: {
      agent: "EmailContentAgent",
      situation,
      inputs_used: {
        candidate_id: candidate?.id ?? "",
        candidate_name: candidate?.name ?? "",
        role,
        phone_call_url_present: Boolean(cleanText(phoneCallUrl)),
        strengths_count: strengths.length,
        memory_items_count: retrievedMemory.length,
      },
    },
  }
}
