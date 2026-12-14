import { useSyncExternalStore } from 'react'

// Light/dark theme. The choice is per device (localStorage), applied as the `dark` class on <html>;
// index.html applies it before React starts so the page does not flash light.
export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
let memory: ThemePref | null = null // fallback when storage is blocked

export function getPref(): ThemePref {
  if (memory) return memory
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system' } catch { return 'system' }
}
const isDark = () => document.documentElement.classList.contains('dark')

function apply() {
  const p = getPref()
  document.documentElement.classList.toggle('dark', p === 'dark' || (p === 'system' && media().matches))
  listeners.forEach(l => l())
}

export function setPref(p: ThemePref) {
  try { if (p === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); memory = null } catch { memory = p /* storage blocked: applies for this visit only */ }
  apply()
}

media().addEventListener('change', () => { if (getPref() === 'system') apply() })

function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }
export const usePref = () => useSyncExternalStore(subscribe, getPref)
export const useDark = () => useSyncExternalStore(subscribe, isDark)
