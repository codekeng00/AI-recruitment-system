interface Props {
  dark: boolean
  toggleDark: () => void
  demoMode: boolean
  toggleDemo: () => void
}

export default function Header({ dark, toggleDark, demoMode, toggleDemo }: Props) {
  return (
    <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-5 h-13 flex items-center gap-3 flex-shrink-0 shadow-sm">
      <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
        AI
      </div>
      <div>
        <h1 className="text-sm font-semibold text-slate-800 dark:text-slate-100">AI Recruitment Assistant</h1>
        <p className="text-[10px] text-green-500">● Online</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <button
          onClick={toggleDemo}
          className={`text-[10px] rounded-full px-3 py-1 transition font-medium border ${
            demoMode
              ? "bg-indigo-600 text-white border-indigo-600"
              : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600"
          }`}
        >
          {demoMode ? "◼ Demo On" : "▶ Demo"}
        </button>
        <span className="text-[10px] bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-800 rounded-full px-3 py-1">
          AI Maratono 2026
        </span>
        <button
          onClick={toggleDark}
          title="Toggle dark mode"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          {dark ? "☀️" : "🌙"}
        </button>
      </div>
    </header>
  )
}
