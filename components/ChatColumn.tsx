"use client"

import { useRef, useEffect } from "react"
import ConfigPanel from "./ConfigPanel"
import type { Step } from "@/lib/types"

interface Message {
  id: string
  role: string
  content?: string
  parts?: Array<{ type?: string; text?: string }>
}

interface Props {
  configOpen: boolean
  jd: string
  files: string[]
  onConfigToggle: () => void
  onJdChange: (val: string) => void
  onFilesAdd: (files: File[]) => void
  onFileRemove: (index: number) => void
  onAnalyze: () => void
  analysisError?: string
  isAnalyzing?: boolean
  analysisReady?: boolean
  candidateNames?: string[]
  messages: Message[]
  isLoading: boolean
  chatError?: string
  chatInput: string
  onInputChange: (val: string) => void
  onSend: (e: React.SyntheticEvent) => void
  onQuickSend?: (text: string) => void
  // 当前激活的候选人（用于聊天上下文，NotebookLM 式聚焦源）
  activeCandidateName?: string | null
  demoMode?: boolean
  demoStep?: Step
  onDemoStepChange?: (step: Step) => void
  onExitDemo?: () => void
}

export default function ChatColumn({
  configOpen, jd, files, onConfigToggle, onJdChange, onFilesAdd, onFileRemove, onAnalyze, analysisError, isAnalyzing,
  analysisReady, candidateNames,
  messages, isLoading, chatError, chatInput, onInputChange, onSend, onQuickSend,
  activeCandidateName,
  demoMode, demoStep, onDemoStepChange, onExitDemo,
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, chatError])

  const getMessageText = (message: Message) => {
    const text = message.content ?? message.parts
      ?.filter(part => part.type === "text" && part.text)
      .map(part => part.text)
      .join("") ?? ""

    return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
  }

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700">

      {demoMode ? (
        <div className="border-b border-[#9B7EBD]/40 bg-[#D4BEE4]/20 p-4 dark:border-indigo-800 dark:bg-indigo-950/30">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#3B1E54] dark:text-indigo-300">Guided demo</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Explore a completed workflow using sample data. No files are uploaded and no AI quota is used.
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-green-100 px-2 py-1 text-[10px] font-semibold text-green-700 dark:bg-green-950 dark:text-green-300">
              Free
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {["JD analysis", "Resume parsing", "Candidate ranking", "Detailed report"].map((label, index) => {
              const target = (index + 1) as Step
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => onDemoStepChange?.(target)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                    demoStep === target
                      ? "border-[#3B1E54] bg-[#3B1E54] text-white"
                      : "border-[#9B7EBD]/40 bg-white text-slate-700 hover:border-[#9B7EBD] dark:bg-slate-900 dark:text-slate-200"
                  }`}
                >
                  <span className="mr-1 font-bold">{index + 1}.</span> {label}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={onExitDemo}
            className="mt-3 w-full rounded-lg border border-[#3B1E54] px-3 py-2 text-xs font-semibold text-[#3B1E54] transition hover:bg-[#3B1E54] hover:text-white dark:border-indigo-400 dark:text-indigo-300"
          >
            Analyze my own candidates
          </button>
        </div>
      ) : (
        <ConfigPanel
          open={configOpen}
          jd={jd}
          files={files}
          onToggle={onConfigToggle}
          onJdChange={onJdChange}
          onFilesAdd={onFilesAdd}
          onFileRemove={onFileRemove}
          onAnalyze={onAnalyze}
          analysisError={analysisError}
          isAnalyzing={isAnalyzing}
        />
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {demoMode ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#3B1E54] text-xl font-bold text-white">AI</div>
            <div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Sample workflow ready</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Use the tour steps above or the results tabs. Candidate rows open score evidence and interview questions.
              </p>
            </div>
            <div className="max-w-xs rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              Evidence chat and outreach become active after you run a real analysis.
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            {analysisReady ? (
              <>
                <div className="text-4xl">✅</div>
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Analysis complete! Ask me anything.</p>
                <div className="flex flex-col gap-2 w-full max-w-xs mt-1">
                  {[
                    "Who is the top candidate and why?",
                    "Summarise the skill gaps across all candidates.",
                    ...(candidateNames?.slice(0, 1).map(n => `What are ${n}'s key strengths?`) ?? []),
                  ].map(q => (
                    <button
                      key={q}
                      onClick={() => onQuickSend?.(q)}
                      className="text-xs text-left px-3 py-2 rounded-xl border border-[#9B7EBD]/50 dark:border-indigo-800 text-[#3B1E54] dark:text-indigo-400 hover:bg-[#D4BEE4] dark:hover:bg-indigo-950 transition"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="text-4xl">🎯</div>
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Hi, I am your AI Recruitment Assistant</p>
                <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
                  Add a JD and upload resumes above,<br />then ask me anything after the analysis.
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map(msg => (
              <div key={msg.id} className={`flex gap-2 animate-slide-up ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                {msg.role === "assistant" && (
                  <div className="w-8 h-8 rounded-full bg-[#3B1E54] flex items-center justify-center shrink-0 mt-0.5">
                    <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="8" width="18" height="13" rx="3"/>
                      <circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/>
                      <circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/>
                      <path d="M12 8V5"/>
                      <circle cx="12" cy="4" r="1.5" fill="currentColor" stroke="none"/>
                      <path d="M8 21v-1M16 21v-1"/>
                    </svg>
                  </div>
                )}
                <div className={`max-w-[80%] px-3 py-2 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-[#3B1E54] text-white rounded-br-sm"
                    : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-sm border border-slate-200 dark:border-slate-700 rounded-bl-sm"
                }`}>
                  {getMessageText(msg)}
                </div>
                {msg.role === "user" && (
                  <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <svg className="w-4 h-4 text-slate-600 dark:text-slate-300" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="8" r="4"/>
                      <path d="M4 20c0-3.866 3.582-7 8-7s8 3.134 8 7"/>
                    </svg>
                  </div>
                )}
              </div>
            ))}
            {isLoading && (
              <div className="flex gap-2">
                <div className="w-8 h-8 rounded-full bg-[#3B1E54] flex items-center justify-center shrink-0 mt-0.5">
                    <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="8" width="18" height="13" rx="3"/>
                      <circle cx="9" cy="14" r="1.5" fill="currentColor" stroke="none"/>
                      <circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none"/>
                      <path d="M12 8V5"/>
                      <circle cx="12" cy="4" r="1.5" fill="currentColor" stroke="none"/>
                      <path d="M8 21v-1M16 21v-1"/>
                    </svg>
                  </div>
                <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm px-3 py-2.5 rounded-2xl rounded-bl-sm flex gap-1 items-center">
                  {[0, 150, 300].map(d => (
                    <div key={d} className="w-1.5 h-1.5 bg-slate-400 dark:bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            )}
            {chatError && (
              <div className="flex gap-2">
                <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/50 flex items-center justify-center shrink-0 mt-0.5">
                    <svg className="w-4 h-4 text-red-600 dark:text-red-400" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 2L1 21h22L12 2zm0 3.5L20.5 19h-17L12 5.5zM11 10v4h2v-4h-2zm0 6v2h2v-2h-2z"/>
                    </svg>
                  </div>
                <div className="max-w-[80%] bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 px-3 py-2 rounded-2xl rounded-bl-sm text-xs leading-relaxed">
                  {chatError}
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Active Candidate Context Indicator - NotebookLM style source focus */}
      {activeCandidateName && (
        <div className="px-3 py-1.5 text-xs text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/30 border-t border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5">
          <span>🎯</span>
          <span>focus: <strong>{activeCandidateName}</strong></span>
          <span className="text-slate-400 dark:text-slate-500 ml-auto text-[10px]">This issue will be automatically associated with the candidate.</span>
        </div>
      )}

      {/* Input */}
      <div className="border-t border-slate-200 dark:border-slate-700 px-3 py-3 flex-shrink-0">
        <form onSubmit={onSend} className="flex gap-2 items-end">
          <textarea
            className="flex-1 border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 outline-none focus:border-[#9B7EBD] focus:ring-2 focus:ring-[#D4BEE4] dark:focus:ring-indigo-900 transition resize-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
            rows={2}
            value={chatInput}
            onChange={e => onInputChange(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSend(e) } }}
            placeholder={"Ask a follow-up, e.g. Why is Zhang San ranked first?\n(Enter to send · Shift+Enter for new line)"}
            disabled={isLoading || demoMode}
          />
          <button
            type="submit"
            disabled={isLoading || demoMode || !chatInput.trim()}
            className="bg-[#3B1E54] hover:bg-[#2e1642] disabled:bg-slate-200 dark:disabled:bg-slate-700 text-white disabled:text-slate-400 dark:disabled:text-slate-500 px-4 py-2 rounded-xl text-xs font-medium transition self-end"
          >
            Send
          </button>
        </form>
      </div>

    </div>
  )
}
