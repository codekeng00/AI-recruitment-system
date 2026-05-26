"use client"

import { useEffect, useState } from "react"
import { CANDIDATES } from "@/data/candidates"
import type { WorkflowResult } from "@/lib/types"

function CountUp({ to, duration = 900 }: { to: number; duration?: number }) {
  const [val, setVal] = useState(0)
  useEffect(() => {
    let frame: number
    const start = performance.now()
    const tick = (now: number) => {
      const p = Math.min((now - start) / duration, 1)
      setVal(Math.round(p * to))
      if (p < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [to, duration])
  return <>{val}</>
}

interface Props {
  result?: WorkflowResult | null
  selectedIdx: number
  onSelect: (index: number) => void
}

export default function StepDetail({ result, selectedIdx, onSelect }: Props) {
  if (result && !result.leaderboard?.length) {
    return (
      <div className="p-5">
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-sm font-semibold text-red-800 dark:text-red-200">No candidate detail available</p>
          <p className="text-xs text-red-700 dark:text-red-300 mt-1">
            The backend did not return a ranked candidate. Check the parsing failure details in the ranking view.
          </p>
        </div>
      </div>
    )
  }

  const backendCandidates = result?.leaderboard?.map(candidate => {
    const guide = result.interviewer_guides.find(item => item.candidate_name === candidate.name)
    const score = candidate.scoring_breakdown?.finalScore ?? 0
    const bd = candidate.scoring_breakdown

    const pct = (v?: number) => Math.min(100, Math.max(0, Math.round((v ?? 0) * 100)))

    const evidenceText = candidate.match_evidence?.join(' | ') ?? ''
    const strengthsText = [
      candidate.seniority_level ? `Seniority: ${candidate.seniority_level}` : '',
      candidate.years_experience ? `${candidate.years_experience} years experience` : '',
      candidate.hard_skills?.length ? `Skills: ${candidate.hard_skills.join(', ')}` : '',
      evidenceText,
    ].filter(Boolean).join('. ') || candidate.raw_summary || 'No strengths summary was returned.'

    const reasonLines = [
      bd?.hardSkillReason,
      bd?.softSkillReason,
      bd?.experienceReason,
      bd?.educationReason,
      bd?.semanticReason,
    ].filter(Boolean)
    const weaknessText = reasonLines.length
      ? reasonLines.join(' | ')
      : guide?.gaps?.join(' ') || 'No major gaps were returned.'

    return {
      name: candidate.name,
      score,
      medal: `#${candidate.rank ?? 0}`,
      skills: [
        { name: 'Hard skills',   score: pct(bd?.hardSkillScore) },
        { name: 'Soft skills',   score: pct(bd?.softSkillScore) },
        { name: 'Experience',    score: pct(bd?.experienceScore) },
        { name: 'Education',     score: pct(bd?.educationScore) },
        { name: 'Semantic fit',  score: pct(bd?.semanticScore) },
      ],
      strengths: strengthsText,
      weakness: weaknessText,
      questions: [...(guide?.technical_questions ?? []), ...(guide?.behavioral_questions ?? [])],
      sourceFile: candidate.source_file,
      rawSummary: candidate.raw_summary,
      parsingWarnings: candidate.parsing_warnings ?? [],
    }
  })

  const candidates = backendCandidates?.length ? backendCandidates : CANDIDATES
  const c = candidates[Math.min(selectedIdx, candidates.length - 1)]
  const r = 36
  const circ = 2 * Math.PI * r
  const offset = circ - (c.score / 100) * circ
  const sourceFile = "sourceFile" in c && typeof c.sourceFile === "string" ? c.sourceFile : ""
  const rawSummary = "rawSummary" in c && typeof c.rawSummary === "string" ? c.rawSummary : ""
  const parsingWarnings = "parsingWarnings" in c && Array.isArray(c.parsingWarnings) ? c.parsingWarnings : []

  return (
    <div className="p-5 flex flex-col gap-4">

      <div className="flex gap-2 flex-wrap">
        {candidates.map((cand, i) => (
          <button
            key={`${cand.name}-${i}`}
            onClick={() => onSelect(i)}
            className={`text-xs px-3 py-1 rounded-full border transition ${
              i === selectedIdx
                ? "bg-[#3B1E54] text-white border-[#3B1E54]"
                : "text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-[#9B7EBD] dark:hover:border-indigo-500"
            }`}
          >
            {cand.medal} {cand.name}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 flex gap-5 items-center">
        <div className="shrink-0 flex flex-col items-center gap-1">
          <svg width="90" height="90" viewBox="0 0 90 90">
            <defs>
              <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#3B1E54" />
                <stop offset="100%" stopColor="#D4BEE4" />
              </linearGradient>
            </defs>
            <circle cx="45" cy="45" r={r} fill="none" stroke="#e2e8f0" strokeWidth="9" />
            <circle
              cx="45" cy="45" r={r} fill="none" stroke="url(#sg)" strokeWidth="9"
              strokeDasharray={circ} strokeDashoffset={offset}
              strokeLinecap="round" transform="rotate(-90 45 45)"
              style={{ transition: "stroke-dashoffset .6s ease" }}
            />
            <text x="45" y="41" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--svg-score-text)"><CountUp to={c.score} /></text>
            <text x="45" y="54" textAnchor="middle" fontSize="9" fill="var(--svg-score-sub)">Overall</text>
          </svg>
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{c.name}</span>
        </div>

        <div className="flex-1 flex flex-col gap-2">
          {c.skills.map(s => (
            <div key={s.name}>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300 mb-0.5">
                <span>{s.name}</span>
                <span className="font-semibold text-[#3B1E54] dark:text-indigo-400">{s.score}%</span>
              </div>
              <div className="bg-slate-100 dark:bg-slate-700 rounded-full h-1.5">
                <div
                  className="h-1.5 rounded-full"
                  style={{ width: `${Math.max(0, Math.min(100, s.score))}%`, background: "linear-gradient(90deg,#3B1E54,#D4BEE4)", transition: "width .5s ease" }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
        <p className="text-sm font-semibold text-[#3B1E54] dark:text-indigo-400 mb-2">Analysis Report</p>
        {sourceFile && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">Source: {sourceFile}</p>
        )}
        <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
          <span className="text-green-600 dark:text-green-400 font-medium">Strengths: </span>{c.strengths}
        </p>
        <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed mt-1.5">
          <span className="text-red-500 dark:text-red-400 font-medium">To probe: </span>{c.weakness}
        </p>
        {rawSummary && (
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-2">
            <span className="font-medium">Extracted summary: </span>{rawSummary}
          </p>
        )}
        {parsingWarnings.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed mt-2">
            <span className="font-medium">Parsing warnings: </span>{parsingWarnings.join(" ")}
          </p>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
        <p className="text-sm font-semibold text-[#3B1E54] dark:text-indigo-400 mb-3">Recommended Interview Questions</p>
        <div className="flex flex-col gap-2.5">
          {c.questions.map((q, i) => (
            <div key={i} className="flex gap-2.5">
              <div className="w-5 h-5 rounded-full bg-[#D4BEE4] dark:bg-indigo-900/50 text-[#3B1E54] dark:text-indigo-400 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                {i + 1}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{q}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
