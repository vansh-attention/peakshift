import type { CSSProperties } from 'react'
import { pct, rs } from '../lib/format'

export type StratRow = { key: string; label: string; foot: string; net: number; capture: number | null }

/** Strategies as proportional bars against perfect hindsight (the 100% line), sorted by capture.
 *  The selected row is deep teal; the rest are grey bars with full-strength type (no opacity dimming).
 *  Clicking a row paints its schedule on the 96 cells. */
export function StratBars({ rows, perfect, selected, onSelect }: {
  rows: StratRow[]; perfect: number | null; selected: string; onSelect: (key: string) => void
}) {
  const sorted = [...rows].sort((a, b) => (b.capture ?? 0) - (a.capture ?? 0))
  return (
    <div className="sbars" role="group" aria-label="Strategies, valued at the prices that cleared">
      <div className="sb-head">Valued at cleared prices</div>
      {sorted.map((r) => (
        <button key={r.key} className="sb-row" aria-pressed={selected === r.key} onClick={() => onSelect(r.key)}
          title={r.foot}>
          <span className="sb-k"><b>{r.label}</b><span>{pct(r.capture)}</span></span>
          <span className="sb-track" aria-hidden>
            <i style={{ ['--w' as string]: `${Math.max(0, Math.min(1, r.capture ?? 0)) * 100}%` } as CSSProperties} />
          </span>
          <span className="sb-v">{rs(r.net)}</span>
        </button>
      ))}
      {perfect != null && (
        <button className="sb-row perfect" aria-pressed={selected === 'perfect'} onClick={() => onSelect('perfect')}
          title="Upper bound: the schedule that knew the real prices">
          <span className="sb-k"><b>Perfect hindsight</b><span>100%</span></span>
          <span className="sb-track" aria-hidden><i style={{ ['--w' as string]: '100%' } as CSSProperties} /></span>
          <span className="sb-v">{rs(perfect)}</span>
        </button>
      )}
    </div>
  )
}
