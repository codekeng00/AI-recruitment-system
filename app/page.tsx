"use client"

import { useState, useEffect } from "react"
import type { LeaderboardEntry, Step, WorkflowResult } from "@/lib/types"
import { useDarkMode } from "@/hooks/useDarkMode"
import Header from "@/components/Header"
import ChatColumn from "@/components/ChatColumn"
import ResultsColumn from "@/components/ResultsColumn"

interface AnalysisResponse {
  error?: string
  result?: WorkflowResult
}

interface OutreachResponse {
  status?: string
  reason?: string
  recipient?: string
  original_recipient?: string
  linkedin_url?: string
  message?: string
  message_type?: string
}

interface ChatMessage {
  id: string
  role: "user" | "assistant"
  content: string
}

export default function Home() {
  const { dark, toggleDark } = useDarkMode()

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [chatError, setChatError] = useState("")
  const [chatInput, setChatInput] = useState("")

  const [configOpen, setConfigOpen] = useState(true)
  const [jd, setJd] = useState("")
  const [files, setFiles] = useState<string[]>([])
  const [resumeFiles, setResumeFiles] = useState<File[]>([])
  const [step, setStep] = useState<Step>(0)
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [analysisResult, setAnalysisResult] = useState<WorkflowResult | null>(null)
  const [analysisError, setAnalysisError] = useState("")
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [outreachPendingKey, setOutreachPendingKey] = useState<string | null>(null)
  const [outreachStatusByCandidate, setOutreachStatusByCandidate] = useState<Record<string, string>>({})
  const [emailDialogMessage, setEmailDialogMessage] = useState("")

  const [demoMode, setDemoMode] = useState(false)
  const [demoStep, setDemoStep] = useState<Step>(3)
  const [demoSelectedIdx, setDemoSelectedIdx] = useState(0)
  const [showWelcome, setShowWelcome] = useState(false)

  // 跟踪当前激活/选中的候选人（用于聊天上下文，类似 NotebookLM 的"聚焦源"）
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null)
  const [activeCandidateName, setActiveCandidateName] = useState<string | null>(null)

  useEffect(() => {
    if (!window.localStorage.getItem("ai-recruitment-welcome-seen")) {
      setShowWelcome(true)
    }
  }, [])

  // 当 selectedIdx 或 analysisResult 变化时，自动更新 activeCandidate
  useEffect(() => {
    if (analysisResult?.candidates && analysisResult.candidates.length > 0 && selectedIdx >= 0 && selectedIdx < analysisResult.candidates.length) {
      const candidate = analysisResult.candidates[selectedIdx]
      setActiveCandidateId(candidate.id || null)
      setActiveCandidateName(candidate.name || null)
    } else {
      setActiveCandidateId(null)
      setActiveCandidateName(null)
    }
  }, [selectedIdx, analysisResult])

  useEffect(() => {
    if (!emailDialogMessage) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEmailDialogMessage("")
    }
    document.addEventListener("keydown", handler)
    return () => document.removeEventListener("keydown", handler)
  }, [emailDialogMessage])

  const [mobileTab, setMobileTab] = useState<"chat" | "results">("chat")

  const sendMessage = async (text: string) => {
    const cleanText = text.trim()
    if (!cleanText || isLoading) return
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: cleanText }
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setChatError("")
    setIsLoading(true)
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages,
          sessionId: analysisResult?.session_id ?? null,
          analysisReport: analysisResult?.session_id ? null : analysisResult?.report ?? null,
          candidates: analysisResult?.session_id ? null : analysisResult?.candidates ?? null,
          activeCandidateId,
          activeCandidateName,
        }),
      })
      const payload = await response.json() as { answer?: string; error?: string }
      if (!response.ok || !payload.answer) throw new Error(payload.error || "Chat response failed.")
      setMessages(current => [
        ...current,
        { id: crypto.randomUUID(), role: "assistant", content: payload.answer as string },
      ])
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Chat response failed.")
    } finally {
      setIsLoading(false)
    }
  }

  const handleSend = (e: React.SyntheticEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    sendMessage(chatInput)
    setChatInput("")
  }

  const handleQuickSend = (text: string) => {
    sendMessage(text)
  }

  const handleRemoveFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index))
    setResumeFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleAnalyze = async () => {
    if (!jd.trim() || resumeFiles.length === 0 || isAnalyzing) return
    setConfigOpen(false)
    setAnalysisError("")
    setAnalysisResult(null)
    setOutreachPendingKey(null)
    setOutreachStatusByCandidate({})
    setSelectedIdx(0)
    setIsAnalyzing(true)
    setStep(1)

    try {
      setStep(2)
      const formData = new FormData()
      formData.append("jobDescription", jd)
      resumeFiles.forEach(file => formData.append("resumes", file))

      const response = await fetch("/api/analyze", {
        method: "POST",
        body: formData,
      })
      const payload = await response.json() as AnalysisResponse

      if (!response.ok || !payload.result) {
        throw new Error(payload.error ?? "Analysis failed.")
      }

      setAnalysisResult(payload.result)
      setStep(3)
      setMobileTab("results")
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "Analysis failed.")
      setStep(0)
      setConfigOpen(true)
    } finally {
      setIsAnalyzing(false)
    }
  }

  const enterDemo = () => {
    setDemoMode(true)
    setDemoStep(3)
    setDemoSelectedIdx(0)
    setConfigOpen(false)
    setMobileTab("results")
    setShowWelcome(false)
    window.localStorage.setItem("ai-recruitment-welcome-seen", "true")
  }

  const exitDemo = () => {
    setDemoMode(false)
    setConfigOpen(true)
    setMobileTab("chat")
  }

  const toggleDemo = () => {
    if (demoMode) exitDemo()
    else enterDemo()
  }

  const dismissWelcome = () => {
    setShowWelcome(false)
    window.localStorage.setItem("ai-recruitment-welcome-seen", "true")
  }

  const sendOutreach = async (candidate: LeaderboardEntry, channel: "email" | "linkedin") => {
    const sessionId = analysisResult?.session_id
    const candidateId = candidate.id || candidate.name
    const pendingKey = `${candidateId}:${channel}`
    if (!sessionId || !candidateId || outreachPendingKey) return

    setOutreachPendingKey(pendingKey)
    setOutreachStatusByCandidate(prev => ({
      ...prev,
      [candidateId]: channel === "email" ? "Email outreach in progress." : "LinkedIn invite preparation in progress.",
    }))

    try {
      const response = await fetch("/api/outreach", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          candidate_id: candidateId,
          channel,
          mode: "send",
          force: channel === "email",
        }),
      })
      const payload = await response.json() as OutreachResponse

      if (!response.ok) {
        throw new Error(payload.reason || "Outreach failed.")
      }

      if (channel === "linkedin" && payload.linkedin_url) {
        window.open(payload.linkedin_url, "_blank", "noopener,noreferrer")
        if (payload.message && navigator.clipboard) {
          try {
            await navigator.clipboard.writeText(payload.message)
          } catch {
            // Clipboard access can be blocked by browser permissions; the message is still shown in status.
          }
        }
      }

      const emailAddress = candidate.email || payload.recipient || payload.original_recipient
      const emailSentMessage = emailAddress
        ? `The interview invitation has been sent to ${emailAddress}.`
        : "The interview invitation has been sent."

      const statusText = channel === "email" && payload.status === "sent"
        ? emailSentMessage
        : channel === "email" && payload.status === "sent_demo"
        ? emailSentMessage
        : `${channel === "email" ? "Email" : "LinkedIn"} ${payload.status}: ${payload.message_type || "invite"}`

      if (channel === "email" && (payload.status === "sent" || payload.status === "sent_demo")) {
        setEmailDialogMessage(emailSentMessage)
      }

      setOutreachStatusByCandidate(prev => ({
        ...prev,
        [candidateId]: statusText,
      }))
    } catch (error) {
      setOutreachStatusByCandidate(prev => ({
        ...prev,
        [candidateId]: error instanceof Error ? error.message : "Outreach failed.",
      }))
    } finally {
      setOutreachPendingKey(null)
    }
  }

  return (
    <div className={`${dark ? "dark" : ""}`}>
      <div className="flex flex-col h-screen bg-slate-50 dark:bg-slate-950">

        <Header
          dark={dark}
          toggleDark={toggleDark}
          demoMode={demoMode}
          toggleDemo={toggleDemo}
        />
        {isAnalyzing && (
          <div className="h-0.5 flex-shrink-0 overflow-hidden" style={{background: "rgba(59,30,84,0.15)"}}>
            <div className="h-full w-1/2 animate-progress-bar" style={{background: "#9B7EBD"}} />
          </div>
        )}

        <div className="flex flex-1 overflow-hidden min-h-0">
          <div className={`${mobileTab === "chat" ? "flex" : "hidden"} md:flex flex-col w-full md:w-[42%] min-w-0 h-full overflow-hidden`}>
            <ChatColumn
              configOpen={configOpen}
              jd={jd}
              files={files}
              onConfigToggle={() => setConfigOpen(o => !o)}
              onJdChange={setJd}
              onFilesAdd={(items) => {
                setFiles(prev => [...prev, ...items.map(item => item.name)])
                setResumeFiles(prev => [...prev, ...items])
              }}
              onFileRemove={handleRemoveFile}
              onAnalyze={handleAnalyze}
              analysisError={analysisError}
              isAnalyzing={isAnalyzing}
              analysisReady={analysisResult !== null}
              candidateNames={analysisResult?.candidates?.map((c: { name: string }) => c.name) ?? []}
              messages={messages}
              isLoading={isLoading}
              chatError={chatError}
              chatInput={chatInput}
              onInputChange={setChatInput}
              onSend={handleSend}
              onQuickSend={handleQuickSend}
              activeCandidateName={activeCandidateName}
              demoMode={demoMode}
              demoStep={demoStep}
              onDemoStepChange={(nextStep) => {
                setDemoStep(nextStep)
                setMobileTab("results")
              }}
              onExitDemo={exitDemo}
            />
          </div>
          <div className={`${mobileTab === "results" ? "flex" : "hidden"} md:flex flex-col flex-1 min-w-0 overflow-hidden`}>
            <ResultsColumn
              demoMode={demoMode}
              demoStep={demoStep}
              demoSelectedIdx={demoSelectedIdx}
              onDemoStepChange={setDemoStep}
              onDemoSelect={setDemoSelectedIdx}
              step={step}
              onStepChange={setStep}
              selectedIdx={selectedIdx}
              onSelect={setSelectedIdx}
              files={files}
              resumeFiles={resumeFiles}
              result={analysisResult}
              isAnalyzing={isAnalyzing}
              onSendEmailInvite={(candidate) => sendOutreach(candidate, "email")}
              onSendLinkedInInvite={(candidate) => sendOutreach(candidate, "linkedin")}
              outreachPendingKey={outreachPendingKey}
              outreachStatusByCandidate={outreachStatusByCandidate}
            />
          </div>
        </div>

        {/* Mobile tab bar */}
        <div className="md:hidden flex-shrink-0 flex border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <button
            onClick={() => setMobileTab("chat")}
            className={`flex-1 py-3 text-sm font-medium transition border-t-2 ${mobileTab === "chat" ? "text-[#9B7EBD] border-[#9B7EBD]" : "text-slate-400 border-transparent"}`}
          >
            Chat
          </button>
          <button
            onClick={() => setMobileTab("results")}
            className={`flex-1 py-3 text-sm font-medium transition border-t-2 ${mobileTab === "results" ? "text-[#9B7EBD] border-[#9B7EBD]" : "text-slate-400 border-transparent"}`}
          >
            Results
          </button>
        </div>

      </div>


      {emailDialogMessage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center animate-overlay-in px-4"
          style={{ background: "rgba(15,10,25,0.58)", backdropFilter: "blur(4px)" }}
          onClick={() => setEmailDialogMessage("")}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="email-sent-dialog-title"
            aria-describedby="email-sent-dialog-message"
            className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl p-5 animate-slide-up"
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300">
                <span className="text-sm font-bold">OK</span>
              </div>
              <div className="min-w-0 flex-1">
                <p id="email-sent-dialog-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Invitation Sent
                </p>
                <p id="email-sent-dialog-message" className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {emailDialogMessage}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setEmailDialogMessage("")}
                className="rounded-lg bg-[#3B1E54] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#2e1642] focus:outline-none focus:ring-2 focus:ring-[#9B7EBD] focus:ring-offset-2 dark:focus:ring-offset-slate-900"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {showWelcome && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 animate-overlay-in"
          style={{ background: "rgba(15,10,25,0.62)", backdropFilter: "blur(5px)" }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="welcome-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/20 bg-white shadow-2xl dark:bg-slate-900"
          >
            <div className="bg-gradient-to-br from-[#3B1E54] to-[#9B7EBD] px-6 py-6 text-white">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-purple-100">First-time tour</p>
              <h2 id="welcome-title" className="mt-2 text-2xl font-bold">See a complete recruitment analysis</h2>
              <p className="mt-2 text-sm leading-relaxed text-purple-50">
                Explore sample candidates, ranking evidence, detailed reports, and interview questions in under a minute.
              </p>
            </div>
            <div className="p-6">
              <div className="grid grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
                {["JD requirements", "Resume extraction", "Candidate ranking", "Interview guide"].map((item, index) => (
                  <div key={item} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                    <span className="mr-2 font-bold text-[#3B1E54] dark:text-indigo-300">{index + 1}</span>
                    {item}
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                The demo uses built-in sample data and does not upload files or consume AI usage.
              </p>
              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={dismissWelcome}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Use my own data
                </button>
                <button
                  type="button"
                  onClick={enterDemo}
                  className="rounded-lg bg-[#3B1E54] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2e1642]"
                >
                  Start guided demo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
