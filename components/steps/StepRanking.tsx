import { CANDIDATES } from "@/data/candidates"
import type { WorkflowResult } from "@/lib/types"

interface Props {
  result?: WorkflowResult | null
  onSelect: (index: number) => void
}

const PODIUM_HEIGHTS = [80, 56, 40]
const MEDALS = ["1", "2", "3"]

export default function StepRanking({ result, onSelect }: Props) {
  const candidates = result?.leaderboard?.length
    ? result.leaderboard.map((candidate, index) => ({
        name: candidate.name,
        score: candidate.scoring_breakdown?.finalScore ?? 0,
        medal: MEDALS[index] ?? String(index + 1),
      }))
    : CANDIDATES

  const podium = candidates.slice(0, 3)

  return (
    <div className="p-6 flex flex-col gap-5">
      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        Analysis complete - click a candidate to view their backend report
      </p>

      <div className="flex items-end justify-center gap-6">
        {podium.map((c, pos) => (
          <button key={`${c.name}-${pos}`} onClick={() => onSelect(pos)} className="flex flex-col items-center gap-1 group">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">#{pos + 1}</span>
            <div
              className="w-16 rounded-t-xl group-hover:brightness-110 transition"
              style={{
                height: PODIUM_HEIGHTS[pos],
                background: "linear-gradient(180deg,#818cf8,#6366f1)",
                opacity: pos === 0 ? 1 : 0.72,
              }}
            />
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-24 truncate">{c.name}</span>
            <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">{c.score}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {candidates.map((c, i) => (
          <button
            key={`${c.name}-${i}`}
            onClick={() => onSelect(i)}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500 hover:shadow-sm rounded-xl px-4 py-3 flex items-center gap-3 transition text-left"
          >
            <span className="text-xs font-bold text-slate-400 w-7">#{i + 1}</span>
            <span className="flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{c.name}</span>
            <div className="w-24 bg-slate-100 dark:bg-slate-700 rounded-full h-1.5">
              <div
                className="h-1.5 rounded-full"
                style={{ width: `${Math.max(0, Math.min(100, c.score))}%`, background: "linear-gradient(90deg,#6366f1,#818cf8)" }}
              />
            </div>
            <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 min-w-[28px] text-right">{c.score}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
