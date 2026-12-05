import { scaleLinear } from 'd3-scale'
import { useWidth } from './useWidth'

/** Diverging horizontal bars (tornado) or one-sided bars (importance). */
export function HBars({ rows, fmt, diverging }: {
  rows: { label: string; low: number; high?: number }[]; fmt: (v: number) => string; diverging?: boolean
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 190, R = 90, rh = 34, H = rows.length * rh + 8
  const ext = Math.max(...rows.flatMap((r) => [Math.abs(r.low), Math.abs(r.high ?? 0)]), 1e-9)
  // Diverging: value labels sit at both bar ends, so keep a label margin on each side.
  const x = diverging ? scaleLinear().domain([-ext, ext]).range([L + R, w - R]) : scaleLinear().domain([0, ext]).range([L, w - R])
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label="Bar chart">
        {diverging && <line x1={x(0)} x2={x(0)} y1={0} y2={H} stroke="var(--ink)" />}
        {rows.map((r, i) => {
          const y = 4 + i * rh
          const a = diverging ? Math.min(r.low, r.high ?? 0) : 0
          const b = diverging ? Math.max(r.low, r.high ?? 0) : r.low
          return (
            <g key={r.label}>
              <text x={L - 10} y={y + rh / 2 + 4} textAnchor="end" className="lbl-strong" style={{ fontSize: 14 }}>{r.label}</text>
              {diverging ? (<>
                <rect x={x(Math.min(0, r.low))} width={Math.abs(x(r.low) - x(0))} y={y + 6} height={rh - 12} fill="var(--cap)" opacity={0.85} />
                <rect x={x(Math.min(0, r.high ?? 0))} width={Math.abs(x(r.high ?? 0) - x(0))} y={y + 6} height={rh - 12} fill="var(--charge)" opacity={0.85} />
              </>) : <rect x={x(0)} width={x(b) - x(0)} y={y + 6} height={rh - 12} fill="var(--rail)" />}
              {diverging && a < 0 && <text x={x(a) - 6} y={y + rh / 2 + 4} textAnchor="end">{fmt(a)}</text>}
              <text x={x(diverging ? Math.max(b, 0) : b) + 8} y={y + rh / 2 + 4}>{diverging && a >= 0 ? `${fmt(a)} / ${fmt(b)}` : fmt(b)}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
