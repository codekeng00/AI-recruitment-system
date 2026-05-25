export function linkedinMode() {
  return String(process.env.LINKEDIN_OUTREACH_MODE || "simulate").toLowerCase()
}

export async function sendOrSimulateLinkedIn({ candidate, message, mode = "send" }) {
  const configuredMode = linkedinMode()
  if (configuredMode === "disabled") {
    return { status: "failed", reason: "LinkedIn outreach is disabled." }
  }

  if (configuredMode === "api") {
    return {
      status: "failed",
      reason: "Official LinkedIn API sending is not configured for this project yet.",
    }
  }

  const linkedinUrl = candidate?.linkedin_url ||
    `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(candidate?.name || "")}`

  return {
    status: mode === "preview" ? "preview" : "simulated",
    linkedin_url: linkedinUrl,
    message,
  }
}
