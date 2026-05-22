export default function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 text-center p-10">
      <div className="text-5xl opacity-40">📊</div>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Upload resumes and enter a JD</p>
      <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
        Click "Start Analysis" and results<br />will appear here step by step.
      </p>
    </div>
  )
}
