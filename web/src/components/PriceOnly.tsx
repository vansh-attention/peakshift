import { scaleLinear } from 'd3-scale'
import { area, line } from 'd3-shape'
import type { Day } from '../lib/api'
import { num } from '../lib/format'
import { useWidth } from './useWidth'

export function PriceOnly({ day }: { day: Day }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 64, R = 16, T = 24, H = 320, B = 28
  const x = scaleLinear().domain([0, 95]).range([L, w - R])
  const vmax = Math.max(...day.actual)
  const y = scaleLinear().domain([0, Math.max(10000, vmax)]).range([H - B, T]).nice()
  const idx = day.actual.map((_, i) => i)
  const peak = day.actual.indexOf(vmax), trough = day.actual.indexOf(Math.min(...day.actual))
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label={`Clearing price through ${day.date}`}>
        {y.ticks(4).map((t) => (
          <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke={t ? 'var(--rule-soft)' : 'var(--ink)'} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end">{t ? `₹${num(t)}` : '0'}</text></g>
        ))}
        <path d={area<number>().x(x).y0(y(0)).y1((i) => y(day.actual[i]))(idx) ?? ''} fill="var(--band)" opacity={0.6} />
        <path d={line<number>().x(x).y((i) => y(day.actual[i]))(idx) ?? ''} fill="none" stroke="var(--ink)" strokeWidth={3} />
        <circle cx={x(peak)} cy={y(vmax)} r={6} fill="var(--cap)" />
        <text x={Math.min(x(peak) + 10, w - 170)} y={y(vmax) - 10} className="lbl-cap">{day.time[peak]} · ₹{num(vmax)}</text>
        <circle cx={x(trough)} cy={y(day.actual[trough])} r={6} fill="var(--charge)" />
        <text x={x(trough)} y={y(day.actual[trough]) + 24} textAnchor="middle" className="lbl-strong">{day.time[trough]} · ₹{num(day.actual[trough])}</text>
        {[0, 24, 48, 72, 95].map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor="middle">{t === 95 ? '24:00' : day.time[t]}</text>)}
      </svg>
    </div>
  )
}
