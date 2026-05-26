"use client"

import { useChat } from "@ai-sdk/react"
import { useState, useEffect } from "react"
import type { LeaderboardEntry, Step, WorkflowResult } from "@/lib/types"
import { useDarkMode } from "@/hooks/useDarkMode"
import Header from "@/components/Header"
import ChatColumn from "@/components/ChatColumn"
import ResultsColumn from "@/components/ResultsColumn"

export default function Home() {
  const { dark, toggleDark } = useDarkMode()

  const { messages, append, status, error } = useChat({
    api: "/api/chat",
    keepLastMessageOnError: true,
  })
  const isLoading = status === "submitted" || status === "streaming"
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

  const [demoMode, setDemoMode] = useState(false)
  const [demoStep, setDemoStep] = useState<Step>(3)
  const [demoSelectedIdx, setDemoSelectedIdx] = useState(0)

  // 跟踪当前激活/选中的候选人（用于聊天上下文，类似 NotebookLM 的"聚焦源"）
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null)
  const [activeCandidateName, setActiveCandidateName] = useState<string | null>(null)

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

  const sendMessage = (text: string) => {
    append(
      { role: "user", content: text },
      {
        body: {
          sessionId: analysisResult?.session_id ?? null,
          analysisReport: analysisResult?.session_id ? null : analysisResult?.report ?? null,
          candidates: analysisResult?.session_id ? null : analysisResult?.candidates ?? null,
          // 传递当前激活的候选人信息，帮助后端精准检索
          activeCandidateId: activeCandidateId ?? null,
          activeCandidateName: activeCandidateName ?? null,
        },
      },
    )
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
      const payload = await response.json()

      if (!response.ok) {
        throw new Error(payload.error ?? "Analysis failed.")
      }

      setAnalysisResult(payload.result)
      setStep(3)
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "Analysis failed.")
      setStep(0)
      setConfigOpen(true)
    } finally {
      setIsAnalyzing(false)
    }
  }

  const toggleDemo = () => {
    setDemoMode(d => !d)
    setDemoSelectedIdx(0)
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
        }),
      })
      const payload = await response.json()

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

      setOutreachStatusByCandidate(prev => ({
        ...prev,
        [candidateId]: `${channel === "email" ? "Email" : "LinkedIn"} ${payload.status}: ${payload.message_type || "invite"}`,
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
    <div className={`flex flex-col h-screen ${dark ? "dark" : ""}`}>
      <div className="flex flex-col h-screen bg-slate-50 dark:bg-slate-950">

        <Header
          dark={dark}
          toggleDark={toggleDark}
          demoMode={demoMode}
          toggleDemo={toggleDemo}
        />

        <div className="flex flex-1 overflow-hidden">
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
            chatError={error?.message}
            chatInput={chatInput}
            onInputChange={setChatInput}
            onSend={handleSend}
            onQuickSend={handleQuickSend}
            activeCandidateId={activeCandidateId}
            activeCandidateName={activeCandidateName}
          />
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
            result={analysisResult}
            isAnalyzing={isAnalyzing}
            onSendEmailInvite={(candidate) => sendOutreach(candidate, "email")}
            onSendLinkedInInvite={(candidate) => sendOutreach(candidate, "linkedin")}
            outreachPendingKey={outreachPendingKey}
            outreachStatusByCandidate={outreachStatusByCandidate}
          />
        </div>

      </div>
    </div>
  )
}
