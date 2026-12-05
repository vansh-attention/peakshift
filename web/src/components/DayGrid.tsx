import type { Day, Plan } from '../lib/api'
import { num } from '../lib/format'

/** The trading day as its literal structure: 24 hour columns × 4 quarter-hour rows = 96 cells.
 *  Buy cells fill blue (opacity ∝ MW), sell cells fill orange, idle cells carry a price tick. */
export function DayGrid({ day, plan }: { day: Day; plan: Plan }) {
  const pw = Math.max(day.battery.power_mw, 1e-6)
  const vmax = Math.max(...day.actual, 1)
  const hours = Array.from({ length: 24 }, (_, h) => h)
  return (
    <div className="daygrid" role="img" aria-label="96 fifteen-minute blocks: blue cells buy, orange cells sell">
      <div className="dg-corner" />
      {hours.map((h) => <div key={`h${h}`} className="dg-hour">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</div>)}
      {[0, 1, 2, 3].map((q) => (
        <div key={`row${q}`} className="dg-row">
          <div className="dg-q">:{String(q * 15).padStart(2, '0')}</div>
          {hours.map((h) => {
            const b = h * 4 + q
            const c = plan.charge[b], d = plan.discharge[b]
            const kind = d > 1e-6 ? 'sell' : c > 1e-6 ? 'buy' : 'idle'
            const level = kind === 'sell' ? d / pw : kind === 'buy' ? c / pw : 0
            return (
              <div key={b} className={`dg-cell ${kind}`} style={{ ['--lv' as string]: String(0.35 + 0.65 * level) }}
                title={`${day.time[b]} · ₹${num(day.actual[b])}/MWh${kind !== 'idle' ? ` · ${kind} ${num(kind === 'sell' ? d : c, 2)} MW` : ''}`}>
                <i style={{ height: `${(day.actual[b] / vmax) * 100}%` }} />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
