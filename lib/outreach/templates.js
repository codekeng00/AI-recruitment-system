function roleName(requirementProfile) {
  return String(requirementProfile?.role || "the role").trim()
}

export function composeLinkedInInvite({ candidate, requirementProfile }) {
  const role = roleName(requirementProfile)
  const name = candidate?.name || "there"
  return {
    message_type: "linkedin_invite",
    message: `Hi ${name}, I am reaching out about the ${role} opportunity. Your background looks relevant, and I would like to share the next steps for a short job briefing.`,
  }
}
