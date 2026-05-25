"use client"

import { useChat } from "@ai-sdk/react"
import { useState } from "react"
import type { Step, WorkflowResult } from "@/lib/types"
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

  const [demoMode, setDemoMode] = useState(false)
  const [demoStep, setDemoStep] = useState<Step>(3)
  const [demoSelectedIdx, setDemoSelectedIdx] = useState(0)

  const sendMessage = (text: string) => {
    append(
      { role: "user", content: text },
      {
        body: {
          sessionId: analysisResult?.session_id ?? null,
          analysisReport: analysisResult?.session_id ? null : analysisResult?.report ?? null,
          candidates: analysisResult?.session_id ? null : analysisResult?.candidates ?? null,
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
          />
        </div>

      </div>
    </div>
  )
}
