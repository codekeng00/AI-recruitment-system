"use client"

import { useState, useEffect, useLayoutEffect, useRef } from "react"

interface Props {
  open: boolean
  value: string
  onClose: (newValue?: string) => void
}

export default function JdModal({ open, value, onClose }: Props) {
  const [draft, setDraft] = useState(value)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const onCloseRef = useRef(onClose)

  useLayoutEffect(() => { onCloseRef.current = onClose }, [onClose])

  useEffect(() => {
    if (open) {
      setDraft(value)
      textareaRef.current?.focus()
    }
  }, [open, value])

  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current()
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onCloseRef.current(draft)
    }
    document.addEventListener("keydown", handler)
    return () => document.removeEventListener("keydown", handler)
  }, [open, draft])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center animate-overlay-in"
      style={{ background: "rgba(15,10,25,0.65)", backdropFilter: "blur(4px)" }}
      onClick={() => onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jd-modal-title"
        className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full max-w-lg mx-4 animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <span className="text-base">📋</span>
            <span id="jd-modal-title" className="text-sm font-semibold text-[#3B1E54] dark:text-indigo-300">Job Description</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              aria-label="Clear job description"
              onClick={() => setDraft("")}
              className="text-xs text-[#9B7EBD] border border-[#D4BEE4] dark:border-indigo-700 px-2.5 py-1 rounded-full hover:bg-[#D4BEE4]/30 dark:hover:bg-indigo-900/40 transition"
            >
              🗑 Clear
            </button>
            <button
              aria-label="Close"
              onClick={() => onClose()}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 text-lg leading-none transition"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4">
          <textarea
            ref={textareaRef}
            className="w-full h-52 border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 resize-none outline-none focus:border-[#9B7EBD] focus:ring-2 focus:ring-[#D4BEE4] dark:focus:ring-indigo-900 transition leading-relaxed placeholder:text-slate-400 dark:placeholder:text-slate-500"
            placeholder={"Paste or type your job description here...\n\nE.g. We are looking for a Senior Frontend Engineer with 5+ years of experience in React and TypeScript..."}
            value={draft}
            onChange={e => setDraft(e.target.value)}
          />

          {/* Footer */}
          <div className="flex items-center justify-between mt-3">
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {draft.length > 0 ? `${draft.length} chars` : ""}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => onClose()}
                className="text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-600 px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => onClose(draft)}
                className="text-xs text-white bg-[#3B1E54] hover:bg-[#2e1642] px-4 py-1.5 rounded-lg font-medium transition"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
