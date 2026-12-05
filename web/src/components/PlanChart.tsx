import { scaleLinear } from 'd3-scale'
import { area, line } from 'd3-shape'
import type { Day, Plan } from '../lib/api'
import { num } from '../lib/format'
import { useWidth } from './useWidth'

/** Price panel (actual, conformal band, P50) with the stored-energy strip of the selected plan.
 *  Left margin matches the DayGrid's label column (44px) so the time axes line up. */
export function PlanChart({ day, plan, hb = null }: { day: Day; plan: Plan; hb?: number | null }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 44, R = 0, T = 30, priceH = 280, gap = 26, socH = 56
  const H = T + priceH + gap + socH + 6
  const cw = (w - L - R) / 96
  const cx = (i: number) => L + cw * (i + 0.5)
  const vmax = Math.max(...day.actual, ...(day.hi80 ?? []), 1000)
  const yP = scaleLinear().domain([0, vmax]).range([T + priceH, T]).nice()
  const q0 = T + priceH + gap
  const yQ = scaleLinear().domain([0, day.battery.energy_mwh]).range([q0 + socH, q0])
  const idx = day.actual.map((_, i) => i)
  const ln = (arr: number[], y: (v: number) => number) => line<number>().x(cx).y((i) => y(arr[i]))(idx) ?? ''
  const band = day.lo80 && day.hi80
    ? area<number>().x(cx).y0((i) => yP(Math.max(0, day.lo80![i]))).y1((i) => yP(day.hi80![i]))(idx) ?? '' : ''
  const peak = day.actual.indexOf(Math.max(...day.actual))
  const trough = day.actual.indexOf(Math.min(...day.actual))
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label={`Clearing price and forecast band for ${day.date}`}>
        {yP.ticks(4).map((t) => (
          <g key={t}>
            <line x1={L} x2={w - R} y1={yP(t)} y2={yP(t)} stroke={t === 0 ? 'var(--ink)' : 'var(--rule)'} strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={L - 6} y={yP(t) - 4} textAnchor="end">{t === 0 ? '0' : `${num(t / 1000)}k`}</text>
          </g>
        ))}
        {band && <path d={band} fill="var(--band)" />}
        {day.p50 && <path d={ln(day.p50, yP)} fill="none" stroke="var(--blue)" strokeWidth={1.6} strokeDasharray="5 4" />}
        <path d={ln(day.actual, yP)} fill="none" stroke="var(--ink)" strokeWidth={3} strokeLinejoin="round" />
        <rect x={cx(peak) - 5} y={yP(day.actual[peak]) - 5} width={10} height={10} fill="var(--discharge)" />
        <text x={Math.min(cx(peak) + 10, w - 150)} y={yP(day.actual[peak]) - 10} className="lbl-cap">{day.time[peak]} · ₹{num(day.actual[peak])}</text>
        <rect x={cx(trough) - 5} y={yP(day.actual[trough]) - 5} width={10} height={10} fill="var(--blue)" />
        <text x={cx(trough)} y={yP(day.actual[trough]) + 22} textAnchor="middle" className="lbl-strong">{day.time[trough]} · ₹{num(day.actual[trough])}</text>
        {hb != null && (
          // Linked to the hovered cell: the same block on the price line and the stored-energy strip.
          <g aria-hidden>
            <line x1={cx(hb)} x2={cx(hb)} y1={T} y2={q0 + socH} stroke="var(--ink)" strokeWidth={1} />
            <rect x={cx(hb) - 6} y={yP(day.actual[hb]) - 6} width={12} height={12} fill="#fff" stroke="var(--ink)" strokeWidth={2.5} />
          </g>
        )}
        <text x={L} y={q0 - 8} className="lbl-strong">Stored energy, MWh</text>
        <line x1={L} x2={w - R} y1={yQ(0)} y2={yQ(0)} stroke="var(--rule)" />
        <path d={area<number>().x(cx).y0(yQ(0)).y1((i) => yQ(Math.max(0, plan.soc[i])))(idx) ?? ''} fill="var(--blue)" opacity={0.14} />
        <path d={ln(plan.soc, yQ)} fill="none" stroke="var(--blue)" strokeWidth={2} />
        <text x={L - 6} y={yQ(day.battery.energy_mwh) + 4} textAnchor="end">{num(day.battery.energy_mwh, 1)}</text>
      </svg>
    </div>
  )
}
