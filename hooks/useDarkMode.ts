"use client"

import { useEffect, useState } from "react"

export function useDarkMode() {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    setDark(localStorage.getItem("darkMode") === "true")
  }, [])

  const toggleDark = () => {
    setDark(d => {
      localStorage.setItem("darkMode", String(!d))
      return !d
    })
  }

  return { dark, toggleDark }
}
