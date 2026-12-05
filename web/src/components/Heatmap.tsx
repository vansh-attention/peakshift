import { scaleQuantize } from 'd3-scale'
import type { Market } from '../lib/api'
import { num } from '../lib/format'
import { useWidth } from './useWidth'

// One fixed stepped ramp (no free gradients): 9 steps from pale stock to the rail's indigo.
export const RAMP = ['#e7ebf2', '#d3dbe8', '#b9c6dc', '#9db0cf', '#8199c1', '#6681b1', '#4d699f', '#36518a', '#1f2a55']

export function Heatmap({ m }: { m: Market }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const L = 70, T = 8, B = 30
  const rows = m.months.length
  const cw = (w - L - 8) / 24
  const rh = Math.max(7, Math.min(12, 640 / rows))
  const H = T + rows * rh + B
  const color = scaleQuantize<string>().domain([0, 10000]).range(RAMP)
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={H} role="img" aria-label="Average clearing price by month and hour of day">
        {m.values.map((row, r) => row.map((v, h) => (
          <rect key={`${r}-${h}`} x={L + h * cw} y={T + r * rh} width={cw - 1} height={rh - 1} fill={color(v ?? 0)}>
            <title>{`${m.months[r]} ${String(h).padStart(2, '0')}:00 · ₹${num(v)}/MWh`}</title>
          </rect>
        )))}
        {m.months.map((mo, r) => mo.endsWith('-01') || r === 0 ? (
          <text key={mo} x={L - 8} y={T + r * rh + rh - 1} textAnchor="end">{mo.slice(0, 4)}</text>
        ) : null)}
        {[0, 6, 12, 18, 23].map((h) => <text key={h} x={L + h * cw + cw / 2} y={H - 8} textAnchor="middle">{String(h).padStart(2, '0')}:00</text>)}
      </svg>
      <div className="legend" style={{ marginTop: 8 }}>
        {RAMP.map((c, i) => <span key={c}><i className="sw" style={{ background: c }} />{i === 0 ? '₹0' : i === RAMP.length - 1 ? '₹10,000' : ''}</span>)}
      </div>
    </div>
  )
}
