import type { Day, Plan } from '../lib/api'
import { num } from '../lib/format'

type Kind = 'buy' | 'sell' | 'idle'

/** Contiguous runs where a flow is on, as [start, end) blocks. */
function runs(flow: number[]): [number, number][] {
  const out: [number, number][] = []
  let s = -1
  for (let b = 0; b <= flow.length; b++) {
    const on = b < flow.length && flow[b] > 1e-6
    if (on && s < 0) s = b
    if (!on && s >= 0) { out.push([s, b]); s = -1 }
  }
  return out
}

/** First block of the longest selling run (the evening the plan was built around), else the cheapest block. */
function defaultBlock(day: Day, plan: Plan): number {
  let best = -1, bestLen = 0, start = -1
  for (let b = 0; b <= 96; b++) {
    const selling = b < 96 && plan.discharge[b] > 1e-6
    if (selling && start < 0) start = b
    if (!selling && start >= 0) {
      if (b - start > bestLen) { bestLen = b - start; best = start }
      start = -1
    }
  }
  return best >= 0 ? best : day.actual.indexOf(Math.min(...day.actual))
}

/** The trading day as its literal structure: 24 hour columns × 4 quarter-hour rows = 96 cells.
 *  Buy cells fill blue (opacity ∝ MW), sell cells fill orange, idle cells carry a price tick.
 *  Hovering a cell drives the readout below (and the marker on the price chart).
 *  `rule` (the fixed-hours plan) is drawn as dashed frames around its buy and sell windows. */
export function DayGrid({ day, plan, rule, hb = null, onHover }: {
  day: Day; plan: Plan; rule?: Plan; hb?: number | null; onHover?: (b: number | null) => void
}) {
  const pw = Math.max(day.battery.power_mw, 1e-6)
  const vmax = Math.max(...day.actual, 1)
  const hours = Array.from({ length: 24 }, (_, h) => h)
  const kindOf = (b: number): Kind => (plan.discharge[b] > 1e-6 ? 'sell' : plan.charge[b] > 1e-6 ? 'buy' : 'idle')
  const shown = hb ?? defaultBlock(day, plan)
  const k = kindOf(shown)
  const mw = k === 'sell' ? plan.discharge[shown] : k === 'buy' ? plan.charge[shown] : 0
  const ruleBuy = rule ? runs(rule.charge) : [], ruleSell = rule ? runs(rule.discharge) : []
  const span = (rs: [number, number][]) => rs.map(([a, b]) => `${day.time[a]}–${day.time[b] ?? '24:00'}`).join(', ')
  return (
    <>
      <div className="daygrid" role="img" aria-label="96 fifteen-minute blocks: blue cells buy, orange cells sell"
        onMouseLeave={() => onHover?.(null)}>
        <div className="dg-corner" />
        {hours.map((h) => <div key={`h${h}`} className="dg-hour">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</div>)}
        {[0, 1, 2, 3].map((q) => (
          <div key={`row${q}`} className="dg-row">
            <div className="dg-q">:{String(q * 15).padStart(2, '0')}</div>
            {hours.map((h) => {
              const b = h * 4 + q
              const kind = kindOf(b)
              const level = kind === 'sell' ? plan.discharge[b] / pw : kind === 'buy' ? plan.charge[b] / pw : 0
              return (
                <div key={b} className={`dg-cell ${kind}${b === hb ? ' hot' : ''}`} style={{ ['--lv' as string]: String(0.35 + 0.65 * level) }}
                  onMouseEnter={() => onHover?.(b)}>
                  <i style={{ height: `${(day.actual[b] / vmax) * 100}%` }} />
                </div>
              )
            })}
          </div>
        ))}
        {[...ruleBuy, ...ruleSell].map(([a, b]) => (
          <i key={`r${a}`} className="dg-rule" aria-hidden
            style={{ gridColumn: `${Math.floor(a / 4) + 2} / ${Math.ceil(b / 4) + 2}`, gridRow: '2 / span 4' }} />
        ))}
      </div>
      {ruleBuy.length + ruleSell.length > 0 && (
        <p className="dg-rulekey"><i aria-hidden />Dashed frames: the fixed-hours rule buys {span(ruleBuy) || 'never'} and sells {span(ruleSell) || 'never'}</p>
      )}
      <output className="dg-readout" aria-live="polite">
        <em>Block {shown + 1}/96</em>
        <b>{day.time[shown]}–{day.time[shown + 1] ?? '24:00'}</b>
        <b>₹{num(day.actual[shown])}<small>/MWh</small></b>
        <span className={`code ${k}`}>{k === 'idle' ? 'Wait' : `${k === 'sell' ? 'Sell' : 'Buy'} ${num(mw, 2)} MW`}</span>
        <span className="hint">{hb == null ? 'Hover any cell' : 'Cleared price, actual'}</span>
      </output>
    </>
  )
}
