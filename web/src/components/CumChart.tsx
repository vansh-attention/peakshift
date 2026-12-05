import { scaleLinear, scaleTime } from 'd3-scale'
import { line } from 'd3-shape'
import { rsShort } from '../lib/format'
import { useWidth } from './useWidth'

export type Series = { key: string; label: string; values: number[]; color: string; width?: number; dash?: string }

/** Cumulative ₹ over the backtest, one line per strategy, labelled at the right end (no legend lookup). */
export function CumChart({ dates, series }: { dates: string[]; series: Series[] }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 70, R = 230, T = 16, H = 380, B = 28
  const t = dates.map((d) => new Date(d + 'T00:00:00'))
  const x = scaleTime().domain([t[0], t[t.length - 1]]).range([L, w - R])
  const ymax = Math.max(...series.flatMap((s) => s.values))
  const y = scaleLinear().domain([0, ymax]).range([H - B, T]).nice()
  const idx = t.map((_, i) => i)
  // spread end labels so they never collide
  const ends = series.map((s) => ({ s, y: y(s.values[s.values.length - 1]) })).sort((a, b) => a.y - b.y)
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 34) ends[i].y = ends[i - 1].y + 34
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))]
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label="Cumulative rupees earned by each strategy">
        {y.ticks(5).map((v) => (
          <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke={v ? 'var(--rule)' : 'var(--ink)'} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end">{v ? rsShort(v) : '0'}</text></g>
        ))}
        {years.map((yr) => { const d = new Date(`${yr}-01-01T00:00:00`); return d >= t[0] && <text key={yr} x={x(d)} y={H - 6} textAnchor="middle">{yr}</text> })}
        {series.map((s) => (
          <path key={s.key} d={line<number>().x((i) => x(t[i])).y((i) => y(s.values[i]))(idx) ?? ''} fill="none"
            stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash} />
        ))}
        {ends.map(({ s, y: ly }) => (
          <g key={s.key}>
            <rect x={w - R + 8} y={ly - 5} width={10} height={10} fill={s.color} />
            <text x={w - R + 24} y={ly - 2} className="lbl-strong" style={{ fontSize: 13 }}>{s.label}</text>
            <text x={w - R + 24} y={ly + 14}>{rsShort(s.values[s.values.length - 1])}</text>
          </g>
        ))}
      </svg>
    </div>
  )
}
