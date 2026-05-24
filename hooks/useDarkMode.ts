"use client"

import { useState } from "react"

export function useDarkMode() {
  const [dark, setDark] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("darkMode") === "true",
  )

  const toggleDark = () => {
    setDark(d => {
      localStorage.setItem("darkMode", String(!d))
      return !d
    })
  }

  return { dark, toggleDark }
}
