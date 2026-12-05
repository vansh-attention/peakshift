import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

/** One 15-minute cell as drawn. */
export type CellView = {
  kind: 'buy' | 'sell' | 'idle'
  level: number          // executed MW / power, 0..1 (fill height)
  blocked: boolean       // painted, but the battery ran it at zero power
  bar: number            // price / cap, 0..1
  actual: boolean        // bar shows the actual price (ink) rather than yesterday's (grey)
  tick: number | null    // yesterday's level, drawn when the actual bar is shown
}

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const QUARTERS = [0, 1, 2, 3]
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const GLYPH = { buy: 'B', sell: 'S', idle: '' } as const

export function HourLabels({ where }: { where: 'top' | 'bottom' }) {
  return (
    <div className={`gm-hours ${where}`} aria-hidden="true">
      <span />
      {HOURS.map((h) => <span key={h}>{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
    </div>
  )
}

/** Thin strip of stored energy at the end of each block, aligned to the hour columns. */
export function SocStrip({ soc, lo, hi, upTo }: { soc: number[]; lo: number; hi: number; upTo: number | null }) {
  const span = Math.max(hi - lo, 1e-9)
  return (
    <div className="gm-socstrip" aria-hidden="true">
      <span>Battery</span>
      {soc.map((s, b) => (
        <i key={b} className={upTo != null && b > upTo ? 'later' : undefined} style={{ ['--s' as string]: clamp((s - lo) / span, 0, 1) }} />
      ))}
    </div>
  )
}

type Props = {
  cells: CellView[] | null           // null = loading skeleton
  label: string                      // accessible name
  sealed?: boolean
  opening?: boolean
  sealText?: ReactNode
  playhead?: number | null
  paintable?: boolean
  onStroke?: (block: number, first: boolean) => void
  onHover?: (block: number | null) => void
  onInteract?: (active: boolean) => void
  describedBy?: string
}

/** 24 hour columns × 4 quarter rows. Block index = hour * 4 + quarter (column-major). */
export function GameGrid({ cells, label, sealed, opening, sealText, playhead, paintable, onStroke, onHover, onInteract, describedBy }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; last: number } | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const interacting = useRef(false)
  const cb = useRef({ onInteract })
  useEffect(() => { cb.current = { onInteract } })

  // Release the page scroll lock on any pointer release, even outside the grid.
  useEffect(() => {
    const end = () => {
      if (!interacting.current) return
      interacting.current = false
      cb.current.onInteract?.(false)
    }
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
    return () => {
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      end()
    }
  }, [])

  const at = (e: PointerEvent<HTMLDivElement>, clampIt: boolean): number | null => {
    const el = ref.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const cf = (e.clientX - r.left) / (r.width / 24)
    const rf = (e.clientY - r.top) / (r.height / 4)
    if (!clampIt && (cf < 0 || cf >= 24 || rf < 0 || rf >= 4)) return null
    return clamp(Math.floor(cf), 0, 23) * 4 + clamp(Math.floor(rf), 0, 3)
  }

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!paintable || !onStroke || (e.pointerType === 'mouse' && e.button !== 0)) return
    const b = at(e, true)
    if (b == null) return
    e.preventDefault()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* synthetic pointer: no capture */ }
    drag.current = { id: e.pointerId, last: b }
    if (!interacting.current) { interacting.current = true; onInteract?.(true) }
    onStroke(b, true)
    onHover?.(b)
  }

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d && d.id === e.pointerId && onStroke) {
      const b = at(e, true)!
      if (b !== d.last) {
        // Walk the cells between the last and current position so a fast drag leaves no gaps.
        const c0 = Math.floor(d.last / 4), r0 = d.last % 4, c1 = Math.floor(b / 4), r1 = b % 4
        const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0))
        for (let i = 1; i <= steps; i++) {
          const c = Math.round(c0 + ((c1 - c0) * i) / steps), r = Math.round(r0 + ((r1 - r0) * i) / steps)
          onStroke(c * 4 + r, false)
        }
        d.last = b
      }
      onHover?.(b)
      return
    }
    onHover?.(at(e, false))
  }

  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null
  }

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = cursor ?? 0
    let next: number | null = null
    if (e.key === 'ArrowRight') next = Math.min(95, cur + 4)
    else if (e.key === 'ArrowLeft') next = Math.max(0, cur - 4)
    else if (e.key === 'ArrowDown') next = cur % 4 < 3 ? cur + 1 : cur
    else if (e.key === 'ArrowUp') next = cur % 4 > 0 ? cur - 1 : cur
    else if ((e.key === ' ' || e.key === 'Enter') && paintable && onStroke) {
      e.preventDefault(); e.stopPropagation()
      onStroke(cur, true)
      return
    }
    if (next != null) {
      e.preventDefault(); e.stopPropagation()
      setCursor(next)
      onHover?.(next)
    }
  }

  const cls = ['gm-cells', sealed && 'sealed', opening && 'opening', paintable && 'paintable', !cells && 'skeleton'].filter(Boolean).join(' ')
  return (
    <div className="gm-gridbody">
      <div className="gm-qlabels" aria-hidden="true">
        {QUARTERS.map((q) => <span key={q}>:{String(q * 15).padStart(2, '0')}</span>)}
      </div>
      <div
        ref={ref}
        className={cls}
        role={paintable ? 'group' : 'img'}
        aria-roledescription={paintable ? 'paintable day grid' : undefined}
        aria-label={label}
        aria-describedby={describedBy}
        aria-busy={!cells || undefined}
        tabIndex={paintable ? 0 : -1}
        data-lenis-prevent-touch=""
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onPointerLeave={() => { if (!drag.current) onHover?.(null) }}
        onKeyDown={key}
        onFocus={() => { const c = cursor ?? 0; setCursor(c); onHover?.(c) }}
        onBlur={() => { setCursor(null); onHover?.(null) }}
      >
        {Array.from({ length: 96 }, (_, b) => {
          const v = cells?.[b]
          if (!v || sealed) return <div key={b} className="gm-cell" />
          const onDark = v.tick != null && (v.kind === 'idle' ? v.tick <= v.bar : v.tick <= Math.max(v.level, v.bar))
          const c = ['gm-cell', v.blocked ? 'blocked' : v.kind, v.blocked && v.kind, v.actual && 'actual', playhead === b && 'ph', cursor === b && 'cur']
            .filter(Boolean).join(' ')
          return (
            <div key={b} className={c} style={{ ['--lv' as string]: v.level, ['--bar' as string]: v.bar, ['--tk' as string]: v.tick ?? 0 }}>
              {v.kind !== 'idle' && !v.blocked && <i className="f" />}
              {v.blocked && <i className="f" />}
              <i className="p" />
              {v.tick != null && <i className={`t${onDark ? ' dark' : ''}`} />}
              {(v.kind !== 'idle' || v.blocked) && <b>{v.blocked ? '×' : GLYPH[v.kind]}</b>}
            </div>
          )
        })}
        {(sealed || opening) && sealText && <div className="gm-seal"><span>{sealText}</span></div>}
      </div>
    </div>
  )
}
