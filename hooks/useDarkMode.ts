"use client"

import { useSyncExternalStore } from "react"

const STORAGE_KEY = "darkMode"
const CHANGE_EVENT = "darkModeChange"

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange)
  window.addEventListener(CHANGE_EVENT, onStoreChange)

  return () => {
    window.removeEventListener("storage", onStoreChange)
    window.removeEventListener(CHANGE_EVENT, onStoreChange)
  }
}

function getSnapshot() {
  return localStorage.getItem(STORAGE_KEY) === "true"
}

function getServerSnapshot() {
  return false
}

export function useDarkMode() {
  const dark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  const toggleDark = () => {
    localStorage.setItem(STORAGE_KEY, String(!dark))
    window.dispatchEvent(new Event(CHANGE_EVENT))
  }

  return { dark, toggleDark }
}
