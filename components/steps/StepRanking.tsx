"use client"

import { useEffect, useState } from "react"
import { CANDIDATES } from "@/data/candidates"
import type { LeaderboardEntry, WorkflowResult } from "@/lib/types"

function CountUp({ to, duration = 900, delay = 0 }: { to: number; duration?: number; delay?: number }) {
  const [val, setVal] = useState(0)
  useEffect(() => {
    let frame: number
    const timeout = setTimeout(() => {
      const start = performance.now()
      const tick = (now: number) => {
        const p = Math.min((now - start) / duration, 1)
        setVal(Math.round(p * to))
        if (p < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }, delay)
    return () => { clearTimeout(timeout); cancelAnimationFrame(frame) }
  }, [to, duration, delay])
  return <>{val}</>
}

interface Props {
  result?: WorkflowResult | null
  onSelect: (index: number) => void
  onSendEmailInvite?: (candidate: LeaderboardEntry) => void
  onSendLinkedInInvite?: (candidate: LeaderboardEntry) => void
  outreachPendingKey?: string | null
  outreachStatusByCandidate?: Record<string, string>
}

const PODIUM_HEIGHTS = [80, 56, 40]
const MEDALS = ["🥇", "🥈", "🥉"]

function asText(value: unknown) {
  return typeof value === "string" ? value : ""
}

function failureMessage(result: WorkflowResult) {
  if (result.pause_reason) return result.pause_reason
  if (result.parsing_failures?.length) return "Resume parsing did not produce readable candidate text."
  if (result.errors?.length) return "The backend workflow stopped before candidate scoring."
  return "No ranked candidates were returned by the backend."
}

type RankingRow = LeaderboardEntry & {
  score: number
  medal: string
}

function candidateKey(candidate: Pick<LeaderboardEntry, "id" | "name">) {
  return candidate.id || candidate.name
}

export default function StepRanking({
  result,
  onSelect,
  onSendEmailInvite,
  onSendLinkedInInvite,
  outreachPendingKey,
  outreachStatusByCandidate = {},
}: Props) {
  const [ready, setReady] = useState(false)
  useEffect(() => { const t = setTimeout(() => setReady(true), 50); return () => clearTimeout(t) }, [])

  if (result?.status === "needs_clarification") {
    return (
      <div className="p-6 flex flex-col gap-4">
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">Clarification needed</p>
          <p className="text-xs text-amber-800 dark:text-amber-200 mt-1">{result.pause_reason ?? "JD is ambiguous"}</p>
        </div>
        <div className="flex flex-col gap-2">
          {(result.clarification_questions ?? []).map(question => (
            <div key={question.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{question.question}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{question.reason}</p>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (result && !result.leaderboard?.length) {
    return (
      <div className="p-6 flex flex-col gap-4">
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-sm font-semibold text-red-800 dark:text-red-200">
            No candidates ranked
          </p>
          <p className="text-xs text-red-700 dark:text-red-300 mt-1">
            {failureMessage(result)}
          </p>
          {result.status && (
            <p className="text-xs uppercase tracking-wide font-semibold text-red-600 dark:text-red-300 mt-3">
              Status: {result.status}
            </p>
          )}
        </div>

        {result.parsing_failures?.length ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-3">Resume parsing failures</p>
            <div className="flex flex-col gap-2">
              {result.parsing_failures.map((failure, index) => {
                const fileName = asText(failure.file_name) || `Resume ${index + 1}`
                const reason = asText(failure.reason) || "Unable to extract readable text."
                const action = asText(failure.suggested_action)

                return (
                  <div key={`${fileName}-${index}`} className="border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-100">{fileName}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{reason}</p>
                    {action && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{action}</p>}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        {result.errors?.length ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-3">Workflow errors</p>
            <div className="flex flex-col gap-2">
              {result.errors.map((error, index) => (
                <div key={`${error.node}-${index}`} className="border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-100">{error.node}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{error.message}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  const candidates: RankingRow[] = result?.leaderboard?.length
    ? result.leaderboard.map((candidate, index) => ({
        ...candidate,
        name: candidate.name,
        score: candidate.scoring_breakdown?.finalScore ?? 0,
        medal: MEDALS[index] ?? String(index + 1),
      }))
    : CANDIDATES.map((candidate, index) => ({
        id: `demo-candidate-${index + 1}`,
        name: candidate.name,
        score: candidate.score,
        medal: candidate.medal,
      }))

  const podium = candidates.slice(0, 3)

  return (
    <div className="p-6 flex flex-col gap-5">
      <div className="text-center bg-[#D4BEE4]/25 dark:bg-indigo-950/30 border border-[#9B7EBD]/40 dark:border-indigo-800 rounded-lg px-4 py-3">
        <p className="text-sm font-semibold text-[#3B1E54] dark:text-indigo-300">
          Click a podium bar or ranking row to open Details & Report.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          The selected candidate report opens in step 4.
        </p>
      </div>

      <div className="flex items-end justify-center gap-6">
        {podium.map((c, pos) => (
          <button
            key={`${c.name}-${pos}`}
            onClick={() => onSelect(pos)}
            className="flex flex-col items-center gap-2 group cursor-pointer rounded-lg px-2 py-1 transition hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-[#9B7EBD] focus:ring-offset-2 dark:focus:ring-offset-slate-950"
            title="Open Details & Report"
            aria-label={`Open Details & Report for ${c.name}`}
          >
            <span className="text-lg">{MEDALS[pos]}</span>
            <div
              className="w-16 rounded-t-xl group-hover:brightness-110"
              style={{
                height: ready ? PODIUM_HEIGHTS[pos] : 0,
                background: "linear-gradient(180deg,#9B7EBD,#3B1E54)",
                opacity: pos === 0 ? 1 : 0.72,
                transition: `height 0.7s cubic-bezier(0.34,1.56,0.64,1) ${pos * 120}ms`,
              }}
            />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 max-w-32 truncate">{c.name}</span>
            <span className="text-base font-bold text-[#3B1E54] dark:text-indigo-400">
              <CountUp to={c.score} delay={pos * 120} />
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {candidates.map((c, i) => {
          const key = candidateKey(c)
          const emailPending = outreachPendingKey === `${key}:email`
          const linkedinPending = outreachPendingKey === `${key}:linkedin`
          const actionPending = Boolean(outreachPendingKey)
          const emailDisabled = !result?.session_id || !c.email || actionPending
          const linkedinDisabled = !result?.session_id || actionPending
          const status = outreachStatusByCandidate[key]

          return (
            <div
              key={`${c.name}-${i}`}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(i)}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  onSelect(i)
                }
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#9B7EBD] dark:hover:border-indigo-500 hover:shadow-sm rounded-xl px-4 py-3 flex flex-col gap-2 transition animate-fade-in-up cursor-pointer"
              style={{ animationDelay: `${i * 80}ms` }}
            >
              <div className="flex items-center gap-3">
                <button
                  onClick={() => onSelect(i)}
                  className="min-w-0 flex-1 flex items-center gap-3 text-left rounded-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#9B7EBD] focus:ring-offset-2 dark:focus:ring-offset-slate-900"
                  title="Open Details & Report"
                  aria-label={`Open Details & Report for ${c.name}`}
                >
                  <span className="w-7 flex-shrink-0 text-center">{i < 3 ? <span className="text-base">{MEDALS[i]}</span> : <span className="text-xs font-bold text-slate-400">#{i + 1}</span>}</span>
                  <span className="flex-1 text-base font-semibold text-slate-800 dark:text-slate-100 truncate">{c.name}</span>
                  <div className="w-24 bg-slate-100 dark:bg-slate-700 rounded-full h-1.5 flex-shrink-0">
                    <div
                      className="h-1.5 rounded-full"
                      style={{ width: ready ? `${Math.max(0, Math.min(100, c.score))}%` : "0%", background: "linear-gradient(90deg,#3B1E54,#D4BEE4)", transition: `width 0.8s ease ${i * 80 + 200}ms` }}
                    />
                  </div>
                  <span className="text-lg font-bold text-[#3B1E54] dark:text-indigo-400 min-w-[28px] text-right">
                    <CountUp to={c.score} delay={i * 80 + 200} />
                  </span>
                </button>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation()
                      onSendEmailInvite?.(c)
                    }}
                    disabled={emailDisabled}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                    title={!c.email ? "No candidate email detected" : "Send email invite"}
                  >
                    {emailPending ? "Sending" : "Email invite"}
                  </button>
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation()
                      onSendLinkedInInvite?.(c)
                    }}
                    disabled={linkedinDisabled}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {linkedinPending ? "Preparing" : "LinkedIn invite"}
                  </button>
                </div>
              </div>
              {status ? (
                <p className="pl-10 text-xs text-slate-500 dark:text-slate-400">{status}</p>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
