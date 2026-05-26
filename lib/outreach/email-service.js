import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import nodemailer from "nodemailer"

const OUTBOX_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "outbox")

function smtpConfigPresent() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
}

function emailMode() {
  const configuredMode = String(process.env.OUTREACH_EMAIL_MODE || "").toLowerCase()
  if (configuredMode) return configuredMode
  return "smtp"
}

function safeFilePart(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "recipient"
}

async function writeOutboxRecord({ to, subject, text }) {
  await mkdir(OUTBOX_DIR, { recursive: true })
  const createdAt = new Date().toISOString()
  const record = {
    status: "sent_demo",
    provider: "file",
    to,
    subject,
    text,
    created_at: createdAt,
  }
  const timestamp = createdAt.replace(/[:.]/g, "-")
  const filename = `${timestamp}-${safeFilePart(to)}.json`
  const filePath = path.join(OUTBOX_DIR, filename)
  await writeFile(filePath, JSON.stringify(record, null, 2), "utf8")
  return {
    status: "sent_demo",
    provider: "file",
    provider_message_id: filename,
    outbox_path: filePath,
  }
}

async function sendWithSmtp({ to, subject, text }) {
  if (!smtpConfigPresent()) {
    return {
      status: "failed",
      provider: "smtp",
      reason: "Real email delivery requires SMTP_HOST, SMTP_USER, and SMTP_PASS in .env.local.",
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
    accepted: info.accepted ?? [],
    rejected: info.rejected ?? [],
    response: info.response ?? "",
  }
}

export async function sendEmail({ to, subject, text, mode = "preview" }) {
  if (!to) {
    return { status: "failed", reason: "Candidate email is missing." }
  }

  const actualTo = process.env.OUTREACH_EMAIL_RECIPIENT_OVERRIDE || to

  if (mode === "preview") {
    return { status: "preview", provider: "preview" }
  }

  const modeName = emailMode()

  if (modeName === "file") {
    return writeOutboxRecord({ to: actualTo, subject, text })
  }

  const result = await sendWithSmtp({ to: actualTo, subject, text })
  return {
    ...result,
    recipient: actualTo,
    original_recipient: actualTo === to ? "" : to,
  }
}
