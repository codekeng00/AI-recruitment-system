const DEMO_FILES = ["zhang_san_resume.pdf", "li_si_resume.pdf", "wang_wu_resume.pdf"]

interface Props {
  files: string[]
}

export default function StepResumes({ files }: Props) {
  const names = files.length > 0 ? files : DEMO_FILES
  return (
    <div className="p-6 flex flex-col gap-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">Parsing candidate resumes one by one…</p>
      {names.map((name, i) => (
        <div key={`${name}-${i}`} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="text-lg">📄</span>
          <span className="flex-1 text-xs text-slate-700 dark:text-slate-200 truncate">{name}</span>
          {i === 0 && <span className="text-xs text-green-600 font-medium">✓ Parsed</span>}
          {i === 1 && <span className="text-xs text-indigo-500 font-medium">⏳ Parsing…</span>}
          {i >= 2 && <span className="text-xs text-slate-400 dark:text-slate-500">— Waiting</span>}
        </div>
      ))}
    </div>
  )
}
