import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { dayMonthYear, isoShift, weekday } from './fmt'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

type Props = {
  /** The day showing now. */
  value: string
  /** Cleared days run start–end; open days follow (planned now, raced once IEX clears them). */
  start: string
  end: string
  open: string[]
  /** Today in IST, marked on the calendar. */
  today: string
  onPick: (iso: string) => void
  onRandom: () => void
  onClose: (refocus: boolean) => void
  /** The button that opened the picker: a click on it toggles instead of counting as a click outside. */
  anchor: RefObject<HTMLElement | null>
}

const monthOf = (iso: string) => iso.slice(0, 7)
function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/** A month grid for choosing the game day. Keyboard: arrows move a day or a week, PgUp/PgDn a month,
 *  Home/End the first/last playable day, Enter picks, Esc closes. */
export function DatePicker({ value, start, end, open, today, onPick, onRandom, onClose, anchor }: Props) {
  const last = open.length ? open[open.length - 1] : end
  const clamp = (iso: string) => (iso < start ? start : iso > last ? last : iso)
  const [focus, setFocus] = useState(() => clamp(value))
  const [month, setMonth] = useState(() => monthOf(clamp(value)))
  const root = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  const kind = (iso: string) => (iso < start || iso > last ? 'off' : open.includes(iso) ? 'open' : 'day')

  const cells = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7 // Monday first
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const out: (string | null)[] = new Array(lead).fill(null)
    for (let d = 1; d <= n; d++) out.push(`${month}-${String(d).padStart(2, '0')}`)
    while (out.length % 7) out.push(null)
    return out
  }, [month])

  // Focus the active day when the picker opens and after each keyboard move (not on a mouse month flip).
  useEffect(() => {
    if (!moved.current && document.activeElement && root.current?.contains(document.activeElement)) return
    moved.current = false
    grid.current?.querySelector<HTMLButtonElement>(`button[data-iso="${focus}"]`)?.focus({ preventScroll: true })
  }, [focus, month])

  // A press outside closes it (the anchor toggles it itself).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (root.current?.contains(t) || anchor.current?.contains(t)) return
      onClose(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [onClose, anchor])

  const go = (iso: string) => {
    const c = clamp(iso)
    moved.current = true
    setFocus(c)
    if (monthOf(c) !== month) setMonth(monthOf(c))
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    let handled = true
    if (e.key in step) go(isoShift(focus, step[e.key]))
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const ym = shiftMonth(month, e.key === 'PageUp' ? -1 : 1)
      const [y, m] = ym.split('-').map(Number)
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate()
      go(`${ym}-${String(Math.min(Number(focus.slice(8)), dim)).padStart(2, '0')}`)
    } else if (e.key === 'Home') go(start)
    else if (e.key === 'End') go(last)
    else if (e.key === 'Escape') onClose(true)
    else if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).dataset?.iso) {
      const iso = (e.target as HTMLElement).dataset.iso!
      if (kind(iso) !== 'off') onPick(iso)
    } else handled = false
    // Keep the landing's clicker (arrows, PgUp/PgDn) and the page from acting on keys meant for the calendar.
    if (handled) { e.preventDefault(); e.stopPropagation() }
  }

  const canPrev = month > monthOf(start)
  const canNext = month < monthOf(last)
  const [y, m] = month.split('-').map(Number)
  const nextOpen = open[0] ?? null

  return (
    <div ref={root} className="gm-picker" role="dialog" aria-label="Choose a day to play" onKeyDown={onKey}>
      <div className="gm-pk-head">
        <button type="button" className="gm-pk-nav" disabled={!canPrev} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M6.5 1.5 3 5l3.5 3.5" /></svg>
        </button>
        <span className="gm-pk-month" aria-live="polite">{MONTHS[m - 1]} {y}</span>
        <button type="button" className="gm-pk-nav" disabled={!canNext} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 1.5 7 5 3.5 8.5" /></svg>
        </button>
      </div>
      <div className="gm-pk-week" aria-hidden="true">{WEEK.map((w) => <span key={w}>{w.slice(0, 2)}</span>)}</div>
      <div ref={grid} className="gm-pk-grid">
        {cells.map((iso, i) => {
          if (!iso) return <span key={`x${i}`} className="gm-pk-blank" />
          const k = kind(iso)
          const label = `${weekday(iso)} ${dayMonthYear(iso)}${k === 'open' ? ', not cleared yet: plan it now' : k === 'off' ? ', no data' : ''}`
          return (
            <button
              key={iso}
              type="button"
              data-iso={iso}
              className={`gm-pk-day ${k}${iso === today ? ' today' : ''}`}
              aria-pressed={iso === value}
              aria-label={label}
              aria-disabled={k === 'off' || undefined}
              tabIndex={iso === focus ? 0 : -1}
              title={k === 'off' && iso > last ? 'IEX takes bids for the next day only' : undefined}
              onClick={() => { if (k !== 'off') onPick(iso) }}
            >
              {Number(iso.slice(8))}
            </button>
          )
        })}
      </div>
      <div className="gm-pk-foot">
        <p className="gm-pk-legend"><i aria-hidden="true" />Not cleared yet: plan it now, race it once IEX clears it (about 1 pm the day before).</p>
        <div className="gm-pk-actions">
          {nextOpen && <button type="button" className="gm-btn primary" onClick={() => onPick(nextOpen)}>{weekday(nextOpen).slice(0, 3)} {Number(nextOpen.slice(8))} · open</button>}
          <button type="button" className="gm-btn" onClick={onRandom}>Random day</button>
        </div>
      </div>
    </div>
  )
}
