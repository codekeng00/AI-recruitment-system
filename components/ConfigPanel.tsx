import { useState } from "react"
import JdModal from "./JdModal"

interface Props {
  open: boolean
  jd: string
  files: string[]
  onToggle: () => void
  onJdChange: (val: string) => void
  onFilesAdd: (files: File[]) => void
  onFileRemove: (index: number) => void
  onAnalyze: () => void
  analysisError?: string
  isAnalyzing?: boolean
}

export default function ConfigPanel({
  open, jd, files, onToggle, onJdChange, onFilesAdd, onFileRemove, onAnalyze, analysisError, isAnalyzing,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false)

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFilesAdd(Array.from(e.target.files ?? []))
    e.target.value = ""
  }

  const handleModalClose = (newValue?: string) => {
    if (newValue !== undefined) onJdChange(newValue)
    setModalOpen(false)
  }

  const openModal = () => setModalOpen(true)

  if (!open) {
    return (
      <button
        onClick={onToggle}
        className="bg-[#EEEEEE] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-700 transition flex-shrink-0"
      >
        <span className="text-[#3B1E54] dark:text-indigo-400 font-semibold">
          Config - {files.length > 0 ? `${files.length} resume${files.length > 1 ? "s" : ""}` : "no files"}
          {jd ? " - JD entered" : ""}
        </span>
        <span className="text-slate-400 dark:text-slate-500">Expand</span>
      </button>
    )
  }

  return (
    <>
      <div className="bg-[#EEEEEE] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-3 flex-shrink-0 animate-fade-in">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-[#3B1E54] dark:text-indigo-400">Analysis Config</span>
          <button onClick={onToggle} className="text-xs text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">
            Collapse
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* JD trigger */}
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1 font-medium">Job Description (JD)</p>
            {jd ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Edit job description"
                aria-haspopup="dialog"
                onClick={openModal}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    openModal()
                  }
                }}
                className="relative border border-[#9B7EBD] dark:border-indigo-600 rounded-lg h-16 cursor-pointer overflow-hidden hover:border-[#3B1E54] dark:hover:border-indigo-400 transition bg-white dark:bg-slate-700 px-2.5 py-2"
              >
                <p className="text-[9px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">{jd}</p>
                <div className="absolute bottom-1 right-1.5 text-[9px] text-[#9B7EBD] dark:text-indigo-400" aria-hidden="true">✏️ Edit</div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-label="Edit job description"
                aria-haspopup="dialog"
                onClick={openModal}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    openModal()
                  }
                }}
                className="flex flex-col items-center justify-center border-2 border-dashed border-[#9B7EBD]/60 dark:border-indigo-700 rounded-lg h-16 cursor-pointer hover:border-[#9B7EBD] hover:bg-[#D4BEE4]/10 dark:hover:bg-indigo-900/20 transition gap-1 bg-white dark:bg-slate-700"
              >
                <span className="text-sm">✏️</span>
                <span className="text-[11px] text-[#9B7EBD] dark:text-indigo-400 font-medium">Click to edit JD...</span>
              </div>
            )}
          </div>

          {/* Upload */}
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1 font-medium">Upload Resumes</p>
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg h-16 cursor-pointer hover:border-[#9B7EBD] transition gap-0.5 bg-white dark:bg-slate-700">
              <span className="text-xs text-slate-400 dark:text-slate-500">Drop PDF / DOCX / TXT</span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">or click to browse</span>
              <input type="file" multiple accept=".pdf,.docx,.txt,.md" className="hidden" onChange={handleFileChange} />
            </label>
          </div>
        </div>

        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {files.map((f, index) => (
              <div key={`${f}-${index}`} className="bg-[#D4BEE4]/50 dark:bg-indigo-900/50 text-[#3B1E54] dark:text-indigo-300 text-[11px] rounded px-1.5 py-0.5 flex items-center gap-1 group hover:bg-[#D4BEE4] dark:hover:bg-indigo-800/70 transition">
                <span>{f}</span>
                <button
                  type="button"
                  onClick={() => onFileRemove(index)}
                  className="text-[#3B1E54] dark:text-indigo-400 hover:text-[#2e1642] dark:hover:text-indigo-200 font-bold cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                  aria-label={`Remove ${f}`}
                  title="Remove file"
                >
                  &times;
                </button>
              </div>
            ))}
          </div>
        )}

        {analysisError && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400 leading-relaxed">{analysisError}</p>
        )}

        <button
          onClick={onAnalyze}
          disabled={!jd.trim() || files.length === 0 || isAnalyzing}
          className="mt-2 w-full bg-[#3B1E54] hover:bg-[#2e1642] disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-sm font-semibold py-2 rounded-lg transition"
        >
          {isAnalyzing ? "Analyzing..." : "Start Analysis"}
        </button>
      </div>

      {modalOpen && <JdModal open={modalOpen} value={jd} onClose={handleModalClose} />}
    </>
  )
}
