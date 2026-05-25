import type { Step, WorkflowResult } from "@/lib/types"
import { STEP_LABELS } from "@/lib/constants"
import EmptyState from "./steps/EmptyState"
import StepJD from "./steps/StepJD"
import StepResumes from "./steps/StepResumes"
import StepRanking from "./steps/StepRanking"
import StepDetail from "./steps/StepDetail"

interface Props {
  demoMode: boolean
  demoStep: Step
  demoSelectedIdx: number
  onDemoStepChange: (s: Step) => void
  onDemoSelect: (i: number) => void
  step: Step
  onStepChange: (s: Step) => void
  selectedIdx: number
  onSelect: (i: number) => void
  files: string[]
  result: WorkflowResult | null
  isAnalyzing: boolean
}

export default function ResultsColumn({
  demoMode, demoStep, demoSelectedIdx, onDemoStepChange, onDemoSelect,
  step, onStepChange, selectedIdx, onSelect, files, result, isAnalyzing,
}: Props) {
  const activeStep = demoMode ? demoStep : step
  const latestPlan = result?.execution_plan?.slice(-3) ?? []
  const checkpoints = result?.human_checkpoints ?? []
  const actions = result?.agent_actions?.slice(-5) ?? []
  const evidenceCount = result?.evidence_records?.length ?? 0

  return (
    <div className="flex-1 flex flex-col overflow-hidden">

      {/* Step bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex flex-shrink-0">
        {STEP_LABELS.map((label, i) => {
          const s = (i + 1) as Step
          const realDone = !demoMode && step > s
          const isActive = activeStep === s
          const clickable = demoMode

          return (
            <button
              key={label}
              onClick={() => { if (demoMode) onDemoStepChange(s) }}
              disabled={!clickable}
              className={`flex-1 py-2.5 text-center text-[10px] font-medium border-b-2 transition-colors ${
                realDone
                  ? "text-green-600 border-green-500"
                  : isActive
                  ? "text-indigo-600 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400"
                  : demoMode
                  ? "text-slate-500 dark:text-slate-400 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  : "text-slate-300 dark:text-slate-700 border-transparent cursor-not-allowed"
              }`}
            >
              {realDone ? `✓ ${label}` : `${i + 1}. ${label}`}
            </button>
          )
        })}
      </div>

      {!demoMode && result && (
        <div className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-3">
          <div className="grid grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Goal</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400 line-clamp-2">{result.workflow_goal}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Plan</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">{result.current_plan_step || "Ready"} · {latestPlan.length} recent steps</p>
            </div>
            <div className={`rounded-lg border p-3 ${checkpoints.length ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40" : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"}`}>
              <p className="font-semibold text-slate-700 dark:text-slate-200">Checkpoints</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">{checkpoints.length} human review item{checkpoints.length === 1 ? "" : "s"}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Memory</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">{evidenceCount} evidence records · {actions.length} recent actions</p>
            </div>
          </div>
          {(latestPlan.length > 0 || checkpoints.length > 0) && (
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
                <p className="font-semibold text-slate-700 dark:text-slate-200 mb-2">Supervisor Plan</p>
                <div className="space-y-2">
                  {latestPlan.map((item, index) => (
                    <div key={`${item.step}-${index}`} className="flex gap-2 text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{String(item.action ?? "continue")}</span>
                      <span className="line-clamp-1">{String(item.reason ?? "")}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
                <p className="font-semibold text-slate-700 dark:text-slate-200 mb-2">Review Checkpoints</p>
                <div className="space-y-2">
                  {(checkpoints.length ? checkpoints.slice(-3) : [{ reason: "No human checkpoint required.", required_action: "Autonomous workflow continued." }]).map((item, index) => (
                    <div key={`${item.checkpoint_id ?? "cp"}-${index}`} className="text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{String(item.stage ?? "workflow")}: </span>
                      <span>{String(item.reason ?? "")}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step content */}
      <div className="flex-1 overflow-y-auto">
        {demoMode ? (
          <>
            {demoStep === 1 && <StepJD />}
            {demoStep === 2 && <StepResumes files={[]} />}
            {demoStep === 3 && <StepRanking onSelect={i => { onDemoSelect(i); onDemoStepChange(4) }} />}
            {demoStep === 4 && <StepDetail selectedIdx={demoSelectedIdx} onSelect={onDemoSelect} />}
          </>
        ) : (
          <>
            {step === 0 && <EmptyState />}
            {step === 1 && <StepJD profile={result?.requirement_profile} isLoading={isAnalyzing} />}
            {step === 2 && <StepResumes files={files} result={result ?? undefined} />}
            {step === 3 && <StepRanking result={result} onSelect={i => { onSelect(i); onStepChange(4) }} />}
            {step === 4 && <StepDetail result={result} selectedIdx={selectedIdx} onSelect={onSelect} />}
          </>
        )}
      </div>

    </div>
  )
}
