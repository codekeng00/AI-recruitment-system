"use client"

import { useChat } from "@ai-sdk/react"
import { useState } from "react"
import type { Step } from "@/lib/types"
import { useDarkMode } from "@/hooks/useDarkMode"
import Header from "@/components/Header"
import ChatColumn from "@/components/ChatColumn"
import ResultsColumn from "@/components/ResultsColumn"

export default function Home() {
  const { dark, toggleDark } = useDarkMode()

  const { messages, append, status } = useChat({ api: "/api/chat" })
  const isLoading = status === "submitted" || status === "streaming"
  const [chatInput, setChatInput] = useState("")

  const [configOpen, setConfigOpen] = useState(true)
  const [jd, setJd] = useState("")
  const [files, setFiles] = useState<string[]>([])
  const [step, setStep] = useState<Step>(0)
  const [selectedIdx, setSelectedIdx] = useState(0)

  const [demoMode, setDemoMode] = useState(false)
  const [demoStep, setDemoStep] = useState<Step>(3)
  const [demoSelectedIdx, setDemoSelectedIdx] = useState(0)

  const handleSend = (e: React.SyntheticEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    append({ role: "user", content: chatInput })
    setChatInput("")
  }

  const handleAnalyze = () => {
    setConfigOpen(false)
    setStep(1)
    setTimeout(() => setStep(2), 1500)
    setTimeout(() => setStep(3), 3200)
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
            onFilesAdd={names => setFiles(prev => [...prev, ...names])}
            onAnalyze={handleAnalyze}
            messages={messages}
            isLoading={isLoading}
            chatInput={chatInput}
            onInputChange={setChatInput}
            onSend={handleSend}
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
          />
        </div>

      </div>
    </div>
  )
}
