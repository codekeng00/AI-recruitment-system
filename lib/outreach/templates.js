function roleName(requirementProfile) {
  return String(requirementProfile?.role || "the role").trim()
}

function recruiterName() {
  return process.env.OUTREACH_RECRUITER_NAME || "Recruitment Team"
}

export function composePhoneBriefingEmail({ candidate, requirementProfile, phoneCallUrl }) {
  const role = roleName(requirementProfile)
  const name = candidate?.name || "there"
  return {
    message_type: "phone_briefing",
    subject: `Interview invitation: Phone call job briefing for ${role}`,
    text: [
      `Hi ${name},`,
      "",
      `Thank you for your interest in the ${role} opportunity.`,
      "",
      "We would like to invite you to a phone call interview for a job briefing and initial discussion.",
      "",
      "Please choose a suitable time here:",
      phoneCallUrl,
      "",
      "Regards,",
      recruiterName(),
    ].join("\n"),
  }
}

export function composeLinkedInInvite({ candidate, requirementProfile }) {
  const role = roleName(requirementProfile)
  const name = candidate?.name || "there"
  return {
    message_type: "linkedin_invite",
    message: `Hi ${name}, I am reaching out about the ${role} opportunity. Your background looks relevant, and I would like to share the next steps for a short job briefing.`,
  }
}
