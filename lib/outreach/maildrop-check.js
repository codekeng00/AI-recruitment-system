const MAILDROP_API_URL = "https://api.maildrop.cc/graphql"

function maildropEnabled() {
  return process.env.NODE_ENV !== "production" || process.env.MAILDROP_CHECK_ENABLED === "true"
}

function mailboxName(addressOrMailbox) {
  return String(addressOrMailbox ?? "").replace(/@maildrop\.cc$/i, "").trim()
}

async function maildropQuery(query, variables) {
  if (!maildropEnabled()) {
    return { ok: false, reason: "Maildrop checks are disabled outside development/test." }
  }

  const response = await fetch(MAILDROP_API_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  })
  const payload = await response.json()
  if (!response.ok || payload.errors?.length) {
    return {
      ok: false,
      reason: payload.errors?.[0]?.message || `Maildrop API returned ${response.status}.`,
    }
  }
  return { ok: true, data: payload.data }
}

export async function listMaildropInbox(addressOrMailbox) {
  const mailbox = mailboxName(addressOrMailbox)
  if (!mailbox) return { ok: false, reason: "Maildrop mailbox is required." }

  return maildropQuery(
    "query Inbox($mailbox: String!) { inbox(mailbox: $mailbox) { id headerfrom subject date } }",
    { mailbox },
  )
}

export async function getMaildropMessage(addressOrMailbox, id) {
  const mailbox = mailboxName(addressOrMailbox)
  if (!mailbox || !id) return { ok: false, reason: "Maildrop mailbox and message id are required." }

  return maildropQuery(
    "query Message($mailbox: String!, $id: String!) { message(mailbox: $mailbox, id: $id) { id subject data html date headerfrom } }",
    { mailbox, id },
  )
}
