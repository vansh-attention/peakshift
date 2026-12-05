import './how.css'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Bracket } from '../components/Bracket'
import { GridNumber } from '../components/GridNumber'
import type { Proof } from '../lib/api'
import { num, pct, rs } from '../lib/format'
import { useStage, useStageEffect } from '../lib/scroll'
import { Ink } from './Ink'
import { at } from './layout'
import { CAP_RS, HOW_STEPS } from './story'
import type { Story } from './useStoryData'

/** Figure sizes (GridNumber `cell`): the answering figure of a panel, and a second, smaller one. */
const FIG = 'calc(var(--c) / 4.5)'
const FIG_SM = 'calc(var(--c) / 6.5)'
const BLOCKS = Array.from({ length: 96 }, (_, i) => i)
const pad2 = (n: number) => String(n).padStart(2, '0')

/** Hour ticks under a 96-block exhibit, every six hours. */
function Hours() {
  return (
    <div className="hw-hours" aria-hidden>
      {[0, 6, 12, 18, 24].map((h) => <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{pad2(h)}</span>)}
    </div>
  )
}

function BandChart({ story }: { story: Story | null }) {
  const day = story?.day
  const lo = day?.lo80, hi = day?.hi80, p50 = day?.p50
  let plot: ReactNode = null
  if (day && lo && hi && p50) {
    const ymax = Math.max(CAP_RS, ...hi) * 1.04
    const Y = (v: number) => 120 - (v / ymax) * 114
    const step = (a: number[]) => a.map((v, b) => `${b ? `V${Y(v).toFixed(1)}` : `M0,${Y(v).toFixed(1)}`}H${(b + 1) * 10}`).join('')
    const band = `${step(hi)}V${Y(lo[95]).toFixed(1)}${[...lo].reverse().map((_, j) => `H${(95 - j) * 10}${j < 95 ? `V${Y(lo[94 - j]).toFixed(1)}` : ''}`).join('')}Z`
    const capY = Y(CAP_RS)
    plot = (
      <>
        <svg viewBox="0 0 960 120" preserveAspectRatio="none" aria-hidden>
          <line className="hw-base" x1={0} x2={960} y1={120} y2={120} vectorEffect="non-scaling-stroke" />
          <path className="hw-band" d={band} />
          <line className="hw-cap" x1={0} x2={960} y1={capY} y2={capY} vectorEffect="non-scaling-stroke" />
          <path className="hw-p50" d={step(p50)} vectorEffect="non-scaling-stroke" />
          <path className="hw-actual" d={step(day.actual)} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="hw-caplabel" style={{ top: `${(capY / 120) * 100}%` }}>{rs(CAP_RS)} ceiling</span>
      </>
    )
  }
  return (
    <div className="hw-ex">
      <div className="hw-plot">
        <span className="hw-unit">₹/MWh</span>
        {plot}
      </div>
      <Hours />
      <div className="hw-key">
        <span><i className="k-band" />80% band, made the day before</span>
        <span><i className="k-p50" />Median forecast</span>
        <span><i className="k-line" />What cleared</span>
      </div>
    </div>
  )
}

function ScenarioStrips({ story }: { story: Story | null }) {
  const day = story?.day
  const sc = day?.plans.scenario
  const p10 = day?.p10, p50 = day?.p50, p90 = day?.p90
  const lo = p10 && p90 ? Math.min(...p10, ...p90) : 0
  const hi = p10 && p90 ? Math.max(...p10, ...p90) : 0
  const bin = p10 && p90 ? (v: number) => Math.max(0, Math.min(4, Math.floor(((v - lo) / Math.max(1, hi - lo)) * 5))) : null
  const rows: [string, number[] | undefined][] = [['Low (P10)', p10], ['Median (P50)', p50], ['High (P90)', p90]]
  return (
    <div className="hw-ex">
      <div className="hw-strips" role="img" aria-label="Three price scenarios combine into one schedule">
        {rows.map(([label, arr]) => (
          <div key={label} className="hw-strip">
            <span>{label}</span>
            <div className="hw-cells">{BLOCKS.map((i) => <i key={i} className={arr && bin ? `s${bin(arr[i])}` : undefined} />)}</div>
          </div>
        ))}
        <div className="hw-strip plan">
          <span>One plan</span>
          <div className="hw-cells">
            {BLOCKS.map((i) => <i key={i} className={!sc ? undefined : sc.discharge[i] > 1e-6 ? 'sell' : sc.charge[i] > 1e-6 ? 'buy' : undefined} />)}
          </div>
        </div>
        <div className="hw-strip axis"><span /><Hours /></div>
      </div>
      <div className="hw-key">
        <span><em>Cheap</em><span className="hw-ramp">{[0, 1, 2, 3, 4].map((s) => <i key={s} className={`s${s}`} />)}</span><em>Dear</em></span>
        <span><i className="k-buy" />Buy (charge)</span>
        <span><i className="k-sell" />Sell (discharge)</span>
        <span><i className="k-wait" />Wait</span>
      </div>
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
    <div className="hw-ex">
      <div className="hw-wall" role="img" aria-label="Every backtest day as a cell, shaded by the share of hindsight profit PeakShift kept">
        {cells?.map((c, i) => <i key={i} className={c} />)}
      </div>
      <div className="hw-key">
        <span><i className="w3" />98% or more of hindsight{share != null ? ` (${pct(share, 0)} of days)` : ''}</span>
        <span><i className="w2" />95–98%</span>
        <span><i className="w1" />90–95%</span>
        <span><i className="w0" />Under 90%</span>
      </div>
    </div>
  )
}

/** One figure in a panel's figure column: the number, its mono label, then the plain-language note. */
type Stat = { value: string | null; placeholder: string; small?: boolean; label: ReactNode; note: ReactNode }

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
  // Gate for the ink reveal: c1 is the stage's step from page load, so the claim inks in when the stage reaches the
  // screen (time-based, as on every beat), not while it is still far below.
  useEffect(() => {
    const el = pin.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => el.toggleAttribute('data-live', e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [pin])
  const fm = proof?.forecast_metrics
  const days = proof?.meta?.n_days as number | undefined
  const panels: { claim: string; sub: ReactNode; stats: Stat[]; vis: ReactNode }[] = [
    {
      claim: 'Forecast the range.',
      sub: <>A gradient-boosted model (LightGBM), retrained every month on all earlier days, reads recent prices and the calendar: the same block yesterday, the week's pattern, the season. It gives a range, not one number, calibrated so 80% of real prices land inside.</>,
      stats: [
        {
          value: fm ? rs(fm.lgbm_p50.mae) : null, placeholder: '₹000',
          label: <>Average miss per block, <span className="u">₹/MWh</span></>,
          note: <>On days the model never saw. Copying yesterday misses by {fm ? rs(fm.naive1.mae) : '—'}.</>,
        },
        {
          value: fm ? pct(fm.lgbm_p50.coverage_conformal) : null, placeholder: '00.0%', small: true,
          label: 'of real prices fell inside the 80% band',
          note: <>{fm ? pct(fm.lgbm_p50.coverage_raw) : '—'} before calibration.</>,
        },
      ],
      vis: <BandChart story={story} />,
    },
    {
      claim: 'Plan for every scenario.',
      sub: <>A linear program plans on the expected price across a low, a median and a high scenario (weights fixed in advance) and returns one schedule: how much to buy or sell in each block, inside the battery's power, energy and one-cycle-a-day limits.</>,
      stats: [
        {
          value: story ? num(story.ms) : null, placeholder: '00',
          label: 'Milliseconds, round trip',
          note: 'To solve and value five schedules for this day on this machine (HiGHS solver).',
        },
      ],
      vis: <ScenarioStrips story={story} />,
    },
    {
      claim: 'Settle at what cleared.',
      sub: <>Every plan is scored at the prices that actually cleared, never the forecast. Each day is planned only with data up to the day before: no look-ahead, {days != null ? `${days} days in a row` : 'every day in a row'}.</>,
      stats: [
        {
          value: days ? String(days) : null, placeholder: '000',
          label: 'Days replayed out of sample',
          note: 'April 2024 to December 2026.',
        },
      ],
      vis: <DayWall proof={proof} />,
    },
  ]
  return (
    <section ref={outer} className="lp-stage" style={{ height }} id="how" aria-label="How PeakShift works">
      <div ref={pin} className="lp-pin lp-how" data-step="c1" data-seen="c1">
        <div ref={track} className="lp-track">
          {panels.map((p, i) => (
            <div key={HOW_STEPS[i][0]} className="lp-panel">
              <div className="lp-frame">
                <div className="lp-board">
                  <h2 className="hw-claim at" style={at(1, 1.4, 24, 2)}><Ink text={p.claim} /></h2>
                  <p className="hw-lead at" style={at(1, 3.65, 21, 4.4)}>{p.sub}</p>
                  <Bracket className="hw-panel at" style={at(1, 8.2, 33, 10.6)}>
                    <div className="hw-body">
                      {p.vis}
                      <div className="hw-figs">
                        {p.stats.map((s, k) => (
                          <div key={k} className="hw-stat">
                            <GridNumber value={s.value} placeholder={s.placeholder} cell={s.small ? FIG_SM : FIG} tone="ink" />
                            <p className="meta hw-meta">{s.label}</p>
                            <p className="hw-note">{s.note}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Bracket>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="hw-over" aria-hidden>
          <div className="lp-board">
            <div className="hw-prog at" style={at(24, 2, 10, 0.9)}>
              <span className="hw-count">{panels.map((_, i) => <b key={i}>{pad2(i + 1)}</b>)} / {pad2(panels.length)}</span>
              <span className="hw-segs">{panels.map((_, i) => <i key={i} />)}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
