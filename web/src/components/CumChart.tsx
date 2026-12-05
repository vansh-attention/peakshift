import { scaleLinear, scaleTime } from 'd3-scale'
import { line } from 'd3-shape'
import { num } from '../lib/format'
import { useWidth } from './useWidth'

export type Series = { key: string; label: string; values: number[]; color: string; labelColor?: string; width?: number; dash?: string }

/** Cumulative ₹ over the backtest, one line per strategy, labelled at the right end in its own colour (no legend lookup).
 *  One unit throughout: ₹ lakh. */
export function CumChart({ dates, series }: { dates: string[]; series: Series[] }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 56, R = 200, T = 24, H = 380, B = 28
  const t = dates.map((d) => new Date(d + 'T00:00:00'))
  const x = scaleTime().domain([t[0], t[t.length - 1]]).range([L, w - R])
  const ymax = Math.max(...series.flatMap((s) => s.values))
  const y = scaleLinear().domain([0, ymax]).range([H - B, T]).nice()
  const idx = t.map((_, i) => i)
  // spread end labels so they never collide
  const ends = series.map((s) => ({ s, y: y(s.values[s.values.length - 1]) })).sort((a, b) => a.y - b.y)
  const ends0 = ends.map((e) => e.y)
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 40) ends[i].y = ends[i - 1].y + 40
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))]
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label="Cumulative rupees earned by each strategy">
        {y.ticks(5).map((v) => (
          <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke={v ? 'var(--rule)' : 'var(--ink)'} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end">{num(v / 1e5)}</text></g>
        ))}
        <text x={L - 8} y={T - 10} textAnchor="end" className="lbl-strong">₹ lakh</text>
        {years.map((yr) => { const d = new Date(`${yr}-01-01T00:00:00`); return d >= t[0] && <text key={yr} x={x(d)} y={H - 6} textAnchor="middle">{yr}</text> })}
        {series.map((s) => (
          <path key={s.key} d={line<number>().x((i) => x(t[i])).y((i) => y(s.values[i]))(idx) ?? ''} fill="none"
            stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash} />
        ))}
        {ends.map(({ s, y: ly }, i) => {
          const y0 = ends0[i], ink = s.labelColor ?? s.color
          return (
            <g key={s.key}>
              <path d={`M${w - R + 2},${y0} h6 V${ly} h6`} fill="none" stroke={ink} strokeWidth={1} />
              <text x={w - R + 18} y={ly - 2} style={{ fontSize: 16, fontWeight: 700, fill: ink, fontFamily: 'var(--sans)' }}>{s.label}</text>
              <text x={w - R + 18} y={ly + 16} style={{ fontSize: 16, fill: ink }}>₹{num(s.values[s.values.length - 1] / 1e5, 1)} lakh</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
