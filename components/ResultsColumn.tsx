import type { LeaderboardEntry, Step, WorkflowResult } from "@/lib/types"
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
  resumeFiles?: File[]
  result: WorkflowResult | null
  isAnalyzing: boolean
  onSendEmailInvite?: (candidate: LeaderboardEntry) => void
  onSendLinkedInInvite?: (candidate: LeaderboardEntry) => void
  outreachPendingKey?: string | null
  outreachStatusByCandidate?: Record<string, string>
}

export default function ResultsColumn({
  demoMode, demoStep, demoSelectedIdx, onDemoStepChange, onDemoSelect,
  step, onStepChange, selectedIdx, onSelect, files, resumeFiles, result, isAnalyzing,
  onSendEmailInvite, onSendLinkedInInvite, outreachPendingKey, outreachStatusByCandidate,
}: Props) {
  const activeStep = demoMode ? demoStep : step
  const analysisReady = Boolean(result)
  const hasRankedCandidates = Boolean(result?.leaderboard?.length)

  return (
    <div className="flex-1 flex flex-col overflow-hidden">

      {/* Step bar */}
      <div className="bg-[#EEEEEE] dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex flex-shrink-0">
        {STEP_LABELS.map((label, i) => {
          const s = (i + 1) as Step
          const realDone = !demoMode && step > s
          const isActive = activeStep === s
          const clickable = demoMode || (
            analysisReady
              ? s !== 4 || hasRankedCandidates
              : isAnalyzing
              ? s > 0 && s <= step
              : step > 0 && s === step
          )

          return (
            <button
              key={label}
              onClick={() => {
                if (demoMode) {
                  onDemoStepChange(s)
                  return
                }
                if (clickable) onStepChange(s)
              }}
              disabled={!clickable}
              className={`flex-1 py-2.5 text-center text-sm font-medium border-b-2 transition-colors ${
                realDone
                  ? clickable
                    ? "text-green-600 border-green-500 hover:bg-green-50 dark:hover:bg-green-950/20 cursor-pointer"
                    : "text-green-600/50 border-green-500/50 cursor-not-allowed"
                  : isActive
                  ? clickable
                    ? "text-[#3B1E54] dark:text-indigo-400 border-[#3B1E54] dark:border-indigo-400 cursor-pointer"
                    : "text-[#3B1E54] dark:text-indigo-400 border-[#3B1E54] dark:border-indigo-400 cursor-default"
                  : demoMode
                  ? "text-slate-500 dark:text-slate-400 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  : clickable
                  ? "text-slate-500 dark:text-slate-400 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  : "text-slate-300 dark:text-slate-700 border-transparent cursor-not-allowed"
              }`}
            >
              {`${i + 1}. ${label}`}
            </button>
          )
        })}
      </div>

      {/* Step content */}
      <div key={activeStep} className="flex-1 overflow-y-auto animate-fade-in">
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
            {step === 2 && <StepResumes files={files} resumeFiles={resumeFiles} result={result ?? undefined} isAnalyzing={isAnalyzing} />}
            {step === 3 && (
              <StepRanking
                result={result}
                onSelect={i => { onSelect(i); onStepChange(4) }}
                onSendEmailInvite={onSendEmailInvite}
                onSendLinkedInInvite={onSendLinkedInInvite}
                outreachPendingKey={outreachPendingKey}
                outreachStatusByCandidate={outreachStatusByCandidate}
              />
            )}
            {step === 4 && <StepDetail result={result} selectedIdx={selectedIdx} onSelect={onSelect} />}
          </>
        )}
      </div>

    </div>
  )
}
