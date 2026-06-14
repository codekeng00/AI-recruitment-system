import { NextResponse } from "next/server"
import { loadAnalysisSession } from "@/lib/session-store"

export const dynamic = "force-dynamic"

export async function GET(request) {
  const sessionId = new URL(request.url).searchParams.get("session_id")
  if (!sessionId) {
    return NextResponse.json({ status: "failed", reason: "session_id is required." }, { status: 400 })
  }
  try {
    const session = await loadAnalysisSession(sessionId)
    return NextResponse.json({
      status: "ok",
      records: (session.outreach_events ?? []).slice().reverse().slice(0, 50),
    })
  } catch (error) {
    return NextResponse.json(
      { status: "failed", reason: error instanceof Error ? error.message : "Unable to read outbox." },
      { status: 404 },
    )
  }
}
