import { useMemo, useRef } from 'react'
import { GridNumber } from '../components/GridNumber'
import type { Proof } from '../lib/api'
import { num, pct, rs } from '../lib/format'
import { useStage, useStageEffect } from '../lib/scroll'
import { at } from './layout'
import { CAP_RS, HOW_STEPS } from './story'
import type { Story } from './useStoryData'

const FIG = 'calc(var(--c) / 4.5)'

function BandChart({ story }: { story: Story | null }) {
  const day = story?.day
  if (!day?.lo80 || !day.hi80 || !day.p50) return <div className="lp-mini at" style={at(1, 9, 24, 6)} />
  const ymax = Math.max(CAP_RS, ...day.hi80) * 1.04
  const Y = (v: number) => 120 - (v / ymax) * 114
  const step = (a: number[]) => a.map((v, b) => `${b ? `V${Y(v).toFixed(1)}` : `M0,${Y(v).toFixed(1)}`}H${(b + 1) * 10}`).join('')
  const lo = day.lo80
  const band = `${step(day.hi80)}V${Y(lo[95]).toFixed(1)}${[...lo].reverse().map((_, j) => `H${(95 - j) * 10}${j < 95 ? `V${Y(lo[94 - j]).toFixed(1)}` : ''}`).join('')}Z`
  return (
    <div className="lp-mini at" style={at(1, 9, 24, 6)}>
      <svg viewBox="0 0 960 120" preserveAspectRatio="none" aria-hidden>
        <path className="cv-band" d={band} />
        <path className="cv-p50" d={step(day.p50)} vectorEffect="non-scaling-stroke" />
        <path className="cv-actual on" d={step(day.actual)} pathLength={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="lp-mini-legend"><span><i className="sw-band" />80% band, made the day before</span><span><i className="sw-p50" />Median forecast</span><span><i className="sw-line" />What cleared</span></div>
    </div>
  )
}

function ScenarioStrips({ story }: { story: Story | null }) {
  const day = story?.day
  const sc = day?.plans.scenario
  if (!day?.p10 || !day.p50 || !day.p90 || !sc) return <div className="lp-strips at" style={at(1, 9, 24, 6)} />
  const all = [...day.p10, ...day.p90]
  const lo = Math.min(...all), hi = Math.max(...all)
  const bin = (v: number) => Math.max(0, Math.min(4, Math.floor(((v - lo) / Math.max(1, hi - lo)) * 5)))
  const rows: [string, number[]][] = [['Low (P10)', day.p10], ['Median (P50)', day.p50], ['High (P90)', day.p90]]
  return (
    <div className="lp-strips at" style={at(1, 9, 24, 6)} aria-label="Three price scenarios combine into one schedule">
      {rows.map(([label, arr]) => (
        <div key={label} className="lp-strip"><span>{label}</span><div>{arr.map((v, i) => <i key={i} className={`s${bin(v)}`} />)}</div></div>
      ))}
      <div className="lp-strip plan"><span>One plan</span><div>{sc.charge.map((c, i) => <i key={i} className={sc.discharge[i] > 1e-6 ? 'sell' : c > 1e-6 ? 'buy' : ''} />)}</div></div>
    </div>
  )
}

function DayWall({ proof }: { proof: Proof | null }) {
  const cells = useMemo(() => {
    const s = proof?.series
    if (!s?.scenario || !s?.perfect) return null
    return (s.scenario as number[]).map((v, i) => {
      const p = (s.perfect as number[])[i]
      const r = p > 0 ? v / p : 1
      return r >= 0.98 ? 'w3' : r >= 0.95 ? 'w2' : r >= 0.9 ? 'w1' : 'w0'
    })
  }, [proof])
  const share = cells ? cells.filter((c) => c === 'w3').length / cells.length : null
  return (
    <div className="lp-wall at" style={at(1, 9, 24, 6)} role="img" aria-label="Every backtest day as a cell, shaded by the share of hindsight profit PeakShift kept">
      <div className="lp-wall-cells">{cells?.map((c, i) => <i key={i} className={c} />)}</div>
      <div className="lp-mini-legend">
        <span><i className="w3" />98% or more of hindsight{share != null ? ` (${pct(share, 0)} of days)` : ''}</span>
        <span><i className="w2" />95–98%</span><span><i className="w1" />90–95%</span><span><i className="w0" />Under 90%</span>
      </div>
    </div>
  )
}

export function HowTrack({ story, proof }: { story: Story | null; proof: Proof | null }) {
  const { outer, pin, height } = useStage('how', HOW_STEPS)
  const track = useRef<HTMLDivElement>(null)
  // Panel 1 holds through c1; each later step slides one panel in during its first 70%.
  useStageEffect('how', (s) => {
    const pos = s.step === 0 ? 0 : s.step - 1 + Math.min(1, s.sp / 0.7)
    const e = pos - Math.floor(pos)
    const eased = Math.floor(pos) + (e < 0.5 ? 2 * e * e : 1 - (-2 * e + 2) ** 2 / 2)
    track.current?.style.setProperty('--tx', eased.toFixed(4))
  })
  const fm = proof?.forecast_metrics
  const days = proof?.meta?.n_days as number | undefined
  const panels = [
    {
      no: '01', claim: 'Forecast the range.',
      sub: <>A gradient-boosted model (LightGBM), retrained every month on all earlier days, reads recent prices and the calendar: the same block yesterday, the week's pattern, the season. It gives a range, not one number, calibrated so 80% of real prices land inside.</>,
      fig: <><GridNumber value={fm ? rs(fm.lgbm_p50.mae) : null} placeholder="₹000" cell={FIG} tone="blue" /><p className="lp-cap">Average miss per block, ₹/MWh, on days the model never saw. Copying yesterday misses by {fm ? rs(fm.naive1.mae) : '—'}.</p></>,
      fig2: <><GridNumber value={fm ? pct(fm.lgbm_p50.coverage_conformal) : null} placeholder="00.0%" cell="calc(var(--c) / 7)" /><p className="lp-cap">of real prices fell inside the 80% band ({fm ? pct(fm.lgbm_p50.coverage_raw) : '—'} before calibration).</p></>,
      vis: <BandChart story={story} />,
    },
    {
      no: '02', claim: 'Plan for every scenario.',
      sub: <>A linear program plans on the expected price across a low, a median and a high scenario (weights fixed in advance) and returns one schedule: how much to buy or sell in each block, inside the battery's power, energy and one-cycle-a-day limits.</>,
      fig: <><GridNumber value={story ? `${num(story.ms)}` : null} placeholder="00" cell={FIG} tone="blue" /><p className="lp-cap">Milliseconds, round trip, to solve and value five schedules for this day on this machine (HiGHS solver).</p></>,
      fig2: null,
      vis: <ScenarioStrips story={story} />,
    },
    {
      no: '03', claim: 'Settle at what cleared.',
      sub: <>Every plan is scored at the prices that actually cleared, never the forecast. Each day is planned only with data up to the day before: no look-ahead, {days != null ? `${days} days in a row` : 'every day in a row'}.</>,
      fig: <><GridNumber value={days ? String(days) : null} placeholder="000" cell={FIG} tone="blue" /><p className="lp-cap">Days replayed out of sample, April 2024 to December 2026.</p></>,
      fig2: null,
      vis: <DayWall proof={proof} />,
    },
  ]
  return (
    <section ref={outer} className="lp-stage" style={{ height }} id="how" aria-label="How PeakShift works">
      <div ref={pin} className="lp-pin lp-how" data-step="c1" data-seen="c1">
        <div ref={track} className="lp-track">
          {panels.map((p) => (
            <div key={p.no} className="lp-panel">
              <div className="lp-frame lp-gridbg">
                <div className="lp-board">
                  <div className="lp-no at" style={at(1, 2, 4, 2)}><GridNumber value={p.no} cell="calc(var(--c) / 5)" tone="blue" animate={false} /></div>
                  <h2 className="lp-claim at" style={at(5, 2, 29, 2)}>{p.claim}</h2>
                  <p className="lp-sub at" style={at(5, 4.4, 20, 4)}>{p.sub}</p>
                  <div className="lp-fig static at" style={at(26, 4.4, 9, 4.5)}>{p.fig}</div>
                  {p.fig2 && <div className="lp-fig static at" style={at(26, 10, 9, 4)}>{p.fig2}</div>}
                  {p.vis}
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="lp-trackdots" aria-hidden>{panels.map((p) => <i key={p.no} />)}</div>
      </div>
    </section>
  )
}
