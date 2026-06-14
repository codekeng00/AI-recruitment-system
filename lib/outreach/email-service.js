import { getCloudflareContext } from "@opennextjs/cloudflare"

export async function sendEmail({ to, subject, text, mode = "preview" }) {
  if (!to) return { status: "failed", reason: "Candidate email is missing." }
  if (mode === "preview") return { status: "preview", provider: "preview", recipient: to }

  const { env } = getCloudflareContext()
  const actualTo = env.OUTREACH_EMAIL_RECIPIENT_OVERRIDE || to

  if (!env.RESEND_API_KEY) {
    return {
      status: "sent_demo",
      provider: "demo",
      provider_message_id: crypto.randomUUID(),
      recipient: actualTo,
      original_recipient: actualTo === to ? "" : to,
    }
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.OUTREACH_FROM || "Recruitment Team <onboarding@resend.dev>",
      to: [actualTo],
      subject,
      text,
    }),
  })
  const payload = await response.json()
  if (!response.ok) {
    return { status: "failed", provider: "resend", reason: payload.message || "Email delivery failed." }
  }
  return {
    status: "sent",
    provider: "resend",
    provider_message_id: payload.id,
    recipient: actualTo,
    original_recipient: actualTo === to ? "" : to,
  }
}
