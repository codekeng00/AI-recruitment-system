"use client"

import { useState, useEffect } from "react"

export function useDarkMode() {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    if (localStorage.getItem("darkMode") === "true") setDark(true)
  }, [])

  const toggleDark = () => {
    setDark(d => {
      localStorage.setItem("darkMode", String(!d))
      return !d
    })
  }

  return { dark, toggleDark }
}
