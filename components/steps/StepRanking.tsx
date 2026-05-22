import { CANDIDATES } from "@/data/candidates"

interface Props {
  onSelect: (index: number) => void
}

const PODIUM_ORDER = [1, 0, 2]
const PODIUM_HEIGHTS = [56, 80, 40]
const PODIUM_OPACITIES = [0.72, 1, 0.5]

export default function StepRanking({ onSelect }: Props) {
  return (
    <div className="p-6 flex flex-col gap-5">
      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        Analysis complete · Click a candidate to view their full report
      </p>

      {/* Podium */}
      <div className="flex items-end justify-center gap-6">
        {PODIUM_ORDER.map((candidateIdx, pos) => {
          const c = CANDIDATES[candidateIdx]
          return (
            <button key={c.name} onClick={() => onSelect(candidateIdx)} className="flex flex-col items-center gap-1 group">
              <span className="text-xl">{c.medal}</span>
              <div
                className="w-16 rounded-t-xl group-hover:brightness-110 transition"
                style={{
                  height: PODIUM_HEIGHTS[pos],
                  background: "linear-gradient(180deg,#818cf8,#6366f1)",
                  opacity: PODIUM_OPACITIES[pos],
                }}
              />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{c.name}</span>
              <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">{c.score}</span>
            </button>
          )
        })}
      </div>

      {/* Ranked list */}
      <div className="flex flex-col gap-2">
        {CANDIDATES.map((c, i) => (
          <button
            key={c.name}
            onClick={() => onSelect(i)}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500 hover:shadow-sm rounded-xl px-4 py-3 flex items-center gap-3 transition text-left"
          >
            <span className="text-lg">{c.medal}</span>
            <span className="flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{c.name}</span>
            <div className="w-24 bg-slate-100 dark:bg-slate-700 rounded-full h-1.5">
              <div
                className="h-1.5 rounded-full"
                style={{ width: `${c.score}%`, background: "linear-gradient(90deg,#6366f1,#818cf8)" }}
              />
            </div>
            <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 min-w-[28px] text-right">{c.score}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
