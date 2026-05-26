import type { WorkflowResult } from "@/lib/types"

const DEMO_FILES = ["zhang_san_resume.pdf", "li_si_resume.pdf", "wang_wu_resume.pdf"]

interface Props {
  files: string[]
  resumeFiles?: File[]
  result?: WorkflowResult
  isAnalyzing?: boolean
}

export default function StepResumes({ files, resumeFiles, result, isAnalyzing }: Props) {
  const names = files.length > 0 ? files : DEMO_FILES
  const candidates = result?.candidates ?? []
  const checkpoints = result?.human_checkpoints?.filter(item => item.stage === "resume_quality_gate") ?? []
  const rows = candidates.length > 0
    ? candidates
    : names.map((name) => ({
        name,
        source_file: name,
        parsing_quality_score: undefined,
      }))

  return (
    <div className="p-6 flex flex-col gap-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">Parsing candidate resumes and checking parse quality.</p>
      {checkpoints.map(item => (
        <div key={String(item.checkpoint_id)} className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          <p className="font-semibold">{String(item.reason)}</p>
          <p className="mt-1">{String(item.required_action)}</p>
        </div>
      ))}
      {rows.map((candidate, i) => {
        const file = resumeFiles?.[i]
        const handleOpen = file
          ? () => {
              const url = URL.createObjectURL(file)
              window.open(url, "_blank", "noopener,noreferrer")
              setTimeout(() => URL.revokeObjectURL(url), 10000)
            }
          : undefined

        return (
        <div
          key={`${candidate.name}-${i}`}
          onClick={handleOpen}
          className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-3 flex items-center gap-3 transition ${handleOpen ? "cursor-pointer hover:border-[#9B7EBD] dark:hover:border-indigo-500 hover:shadow-sm" : ""}`}
          title={handleOpen ? "Click to open file" : undefined}
        >
          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 w-8">DOC</span>
          <div className="flex-1 min-w-0">
            <span className="block text-xs text-slate-700 dark:text-slate-200 truncate">{candidate.name}</span>
            <span className="block text-xs text-slate-400 dark:text-slate-500 truncate">{candidate.source_file ?? names[i] ?? "resume"}</span>
          </div>
          {typeof candidate.parsing_quality_score === "number" ? (
            <span className={`text-xs font-medium ${candidate.parsing_quality_score >= 60 ? "text-green-600" : "text-amber-600"}`}>
              {candidate.parsing_quality_score}/100
            </span>
          ) : isAnalyzing ? (
            <span
              className="inline-block w-16 h-1.5 rounded-full overflow-hidden"
              style={{ background: "rgba(155,126,189,0.2)", animationDelay: `${i * 300}ms` }}
            >
              <span
                className="block h-full rounded-full animate-progress-bar"
                style={{ width: "50%", background: "#9B7EBD", animationDelay: `${i * 300}ms` }}
              />
            </span>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
          )}
        </div>
        )
      })}
    </div>
  )
}
