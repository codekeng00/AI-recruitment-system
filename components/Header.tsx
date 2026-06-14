interface Props {
  dark: boolean
  toggleDark: () => void
  demoMode: boolean
  toggleDemo: () => void
}

export default function Header({ dark, toggleDark, demoMode, toggleDemo }: Props) {
  return (
    <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-5 h-13 flex items-center gap-3 flex-shrink-0 shadow-sm">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg, #3B1E54 0%, #9B7EBD 100%)" }}>
        <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10" cy="8" r="3" />
          <path d="M10 13c-3.314 0-6 2.239-6 5" />
          <circle cx="17.5" cy="17.5" r="3" />
          <path d="M19.914 19.914L22 22" />
        </svg>
      </div>
      <div>
        <h1 className="text-sm font-semibold text-slate-800 dark:text-slate-100">AI Recruitment Assistant</h1>
        <p className="text-[11px] text-green-500"><span aria-hidden="true">●</span> Online</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={toggleDemo}
          aria-pressed={demoMode}
          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
            demoMode
              ? "border-[#3B1E54] bg-[#3B1E54] text-white"
              : "border-[#9B7EBD]/60 bg-white text-[#3B1E54] hover:bg-[#D4BEE4]/40 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950"
          }`}
        >
          {demoMode ? "Exit Demo" : "Try Demo"}
        </button>
        <span className="hidden sm:inline text-xs bg-[#D4BEE4] dark:bg-indigo-900/40 text-[#3B1E54] dark:text-indigo-400 border border-[#9B7EBD]/50 dark:border-indigo-800 rounded-full px-3 py-1">
          AI Marathon 2026
        </span>
        <button
          type="button"
          onClick={toggleDark}
          title="Toggle dark mode"
          className="h-8 rounded-lg px-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          {dark ? "Light" : "Dark"}
        </button>
      </div>
    </header>
  )
}
