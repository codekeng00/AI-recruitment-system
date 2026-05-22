interface Props {
  open: boolean
  jd: string
  files: string[]
  onToggle: () => void
  onJdChange: (val: string) => void
  onFilesAdd: (names: string[]) => void
  onAnalyze: () => void
}

export default function ConfigPanel({ open, jd, files, onToggle, onJdChange, onFilesAdd, onAnalyze }: Props) {
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []).map(f => f.name)
    onFilesAdd(picked)
  }

  if (!open) {
    return (
      <button
        onClick={onToggle}
        className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 w-full flex items-center justify-between px-3 py-2 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-700 transition flex-shrink-0"
      >
        <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
          ⚙ Config · {files.length > 0 ? `${files.length} resume${files.length > 1 ? "s" : ""}` : "no files"}
          {jd ? " · JD entered" : ""}
        </span>
        <span className="text-slate-400 dark:text-slate-500">▼ Expand</span>
      </button>
    )
  }

  return (
    <div className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-3 flex-shrink-0">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">⚙ Analysis Config</span>
        <button onClick={onToggle} className="text-[10px] text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">
          Collapse ▲
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mb-1 font-medium">Job Description (JD)</p>
          <textarea
            className="w-full border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-200 resize-none h-16 outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-200 bg-white dark:bg-slate-700 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            placeholder="Paste job description here…"
            value={jd}
            onChange={e => onJdChange(e.target.value)}
          />
        </div>
        <div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mb-1 font-medium">Upload Resumes</p>
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg h-16 cursor-pointer hover:border-indigo-400 transition gap-0.5 bg-white dark:bg-slate-700">
            <span className="text-[10px] text-slate-400 dark:text-slate-500">⬆ Drag & Drop PDF / DOCX</span>
            <span className="text-[9px] text-slate-400 dark:text-slate-500">or click to browse</span>
            <input type="file" multiple accept=".pdf,.docx" className="hidden" onChange={handleFileChange} />
          </label>
        </div>
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {files.map(f => (
            <span key={f} className="bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[9px] rounded px-1.5 py-0.5">
              📄 {f} ✓
            </span>
          ))}
        </div>
      )}

      <button
        onClick={onAnalyze}
        disabled={!jd.trim() && files.length === 0}
        className="mt-2 w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-[11px] font-semibold py-1.5 rounded-lg transition"
      >
        Start Analysis →
      </button>
    </div>
  )
}
