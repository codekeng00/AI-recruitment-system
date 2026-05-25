import nodemailer from "nodemailer"

function smtpConfigPresent() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
}

export async function sendEmail({ to, subject, text, mode = "preview" }) {
  if (!to) {
    return { status: "failed", reason: "Candidate email is missing." }
  }

  if (mode === "preview") {
    return { status: "preview", provider: "preview" }
  }

  if (!smtpConfigPresent()) {
    return {
      status: "failed",
      provider: "smtp",
      reason: "SMTP_HOST, SMTP_USER, and SMTP_PASS are required to send email.",
    }
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })

  const info = await transporter.sendMail({
    from: process.env.OUTREACH_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
  })

  return {
    status: "sent",
    provider: "smtp",
    provider_message_id: info.messageId,
  }
}
