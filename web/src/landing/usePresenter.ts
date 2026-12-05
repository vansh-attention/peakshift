import { useEffect, useRef, useState } from 'react'
import { scrollToY, stageAnchor, useGlobalProgress } from '../lib/scroll'
import { BEATS } from './story'

/** Scroll position of a beat's clean end state (pinned steps) or its section top (plain sections). */
function beatY(i: number, at?: number): number | null {
  const b = BEATS[i]
  if (b.stage && b.step) return stageAnchor(b.stage, b.step, at)
  const el = b.el ? document.getElementById(b.el) : null
  return el ? el.getBoundingClientRect().top + scrollY : null
}

/** Index of the beat on screen: the last one whose start the page has scrolled past. */
function currentBeat(): number {
  const y = scrollY + 4
  let cur = 0
  for (let i = 0; i < BEATS.length; i++) {
    const start = beatY(i, 0)
    if (start != null && start <= y) cur = i
  }
  return cur
}

function gameInView() {
  const el = document.getElementById('beat')
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.top < innerHeight * 0.6 && r.bottom > innerHeight * 0.4
}

/** Only real text entry blocks the clicker. The game ([data-own-keys]) claims its own letters and digits in a capture
 *  listener while it is on screen, so a focused game button must not swallow PgDn / PgUp / Home / End, nor G P C 1–9
 *  after the game has scrolled away. */
function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el || !el.closest) return false
  return !!el.closest('input, textarea, select, [contenteditable="true"]')
}

export function goToBeat(i: number, immediate = false) {
  const j = Math.max(0, Math.min(BEATS.length - 1, i))
  const y = beatY(j)
  if (y == null) return
  const dist = Math.abs(y - scrollY) / innerHeight
  scrollToY(y, { duration: Math.min(BEATS[j].duration ?? 1.1, 0.7 + dist * 0.35), immediate })
}

/** ?beat=<key> opens the landing on that beat (rehearsal, screenshots). */
function useBeatParam() {
  useEffect(() => {
    const key = new URLSearchParams(location.search).get('beat')
    const i = key ? BEATS.findIndex((b) => b.key === key) : -1
    if (i < 0) return
    const t = window.setTimeout(() => goToBeat(i, true), 700)
    return () => clearTimeout(t)
  }, [])
}

/** Clicker / keyboard driver. PgDn ↓ → next beat, PgUp ↑ ← previous, Home/End, 1–9 jump, G game, P proof, C console.
 *  Letters and digits are left to the game while it is on screen. F5 is swallowed (clickers send it). */
export function usePresenter(go: (page: string) => void) {
  const [beat, setBeat] = useState(0)
  const timer = useRef(0)
  useBeatParam()
  // The counter needs layout reads: settle them once scrolling pauses instead of every frame.
  useGlobalProgress(() => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setBeat(currentBeat()), 90)
  })
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'F5') { e.preventDefault(); return }
      if (typing(e.target)) return
      const game = gameInView()
      const cur = currentBeat()
      const k = e.key
      if (k === 'PageDown' || (k === 'ArrowDown' && !game) || k === 'ArrowRight') { e.preventDefault(); goToBeat(cur + 1) }
      else if (k === 'PageUp' || (k === 'ArrowUp' && !game) || k === 'ArrowLeft') { e.preventDefault(); goToBeat(cur - 1) }
      else if (k === 'Home') { e.preventDefault(); goToBeat(0) }
      else if (k === 'End') { e.preventDefault(); goToBeat(BEATS.length - 1) }
      else if (game) return
      else if (/^[1-9]$/.test(k)) goToBeat(Number(k) - 1)
      else if (k === 'g' || k === 'G') goToBeat(BEATS.findIndex((b) => b.key === 'game'))
      else if (k === 'p' || k === 'P') goToBeat(BEATS.findIndex((b) => b.key === 'proof'))
      else if (k === 'c' || k === 'C') go('plan')
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [go])
  return { beat, total: BEATS.length }
}
