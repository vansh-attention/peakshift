import './proof.css'
import { useEffect, type CSSProperties } from 'react'
import { Bracket } from '../components/Bracket'
import { GridNumber } from '../components/GridNumber'
import { StatBand, StatCell } from '../components/StatBand'
import { Arrow, Tag } from '../components/Tag'
import type { Finance, Meta, Proof } from '../lib/api'
import { num, pct, rs, rsShort } from '../lib/format'
import { scrollToEl, scrollToY, useInView, useStage } from '../lib/scroll'
import { FIN_DEFAULTS } from '../lib/assumptions'
import { Ink } from './Ink'
import { at } from './layout'
import { PROOF_STEPS } from './story'
import type { Story } from './useStoryData'

/** Figure sizes in board units (a figure's font-size is cell × 9.6). */
const BIG = 'calc(var(--c) / 2.75)'
const MID = 'calc(var(--c) / 3.9)'
const GAIN = 'calc(var(--c) / 6)'
const NPV = 'calc(var(--c) / 7.5)'
/** IRR read-outs: never below 32px, so the light 300 weight stays legible on a projector. */
const IRR = 'max(3.34px, calc(var(--c) * 0.115))'
const plus = (s: string) => (s.startsWith('−') ? s : `+${s}`)
/** One unit on the cumulative chart (as in the console): ₹ lakh. */
const lakh = (v: number, d = 1) => `₹${num(v / 1e5, d)} lakh`

/** Drawn order: the comparisons first, PeakShift over them, the dashed hindsight reference on top so both stay visible. */
const SERIES = [
  ['cum_naive_rule', 'Fixed hours', 'k-rule'],
  ['cum_forecast_naive1', "Yesterday's prices", 'k-yday'],
  ['cum_scenario', 'PeakShift', 'k-ps'],
  ['cum_perfect', 'Perfect hindsight', 'k-perfect'],
] as const
/** Smallest vertical distance between two end labels, in % of the chart height (a label is two lines). */
const END_GAP = 14

function CumLines({ proof }: { proof: Proof | null }) {
  const s = proof?.series
  const box = at(1, 5.5, 18, 11.5)
  if (!s?.cum_scenario) return <div className="lp-cum at" style={box} />
  const n = (s.cum_scenario as number[]).length
  const ymax = Math.max(...(s.cum_perfect as number[])) * 1.02
  const X = (i: number) => (i / (n - 1)) * 960
  const Y = (v: number) => 400 - (v / ymax) * 396
  const path = (a: number[]) => a.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('')
  const dates = s.date as string[]
  const ticks = dates.flatMap((d, i) => (d.endsWith('-01-01') || i === 0 ? [[i, d.slice(0, 4)] as const] : []))
  const yt = [0.5e7, 1e7].filter((v) => v < ymax)
  // End labels, pushed apart so close finishes (hindsight, PeakShift, yesterday) never overlap; y0 keeps the true end.
  const ends = SERIES.map(([k, label, cls]) => {
    const a = s[k] as number[]
    const v = a[a.length - 1]
    const y = (Y(v) / 400) * 100
    return { k, label, cls, v, y, y0: y }
  }).sort((p, q) => p.y - q.y)
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + END_GAP)
  return (
    <div className="lp-cum at" style={box}>
      <svg viewBox="0 0 960 400" preserveAspectRatio="none" aria-hidden>
        {yt.map((v) => <line key={v} className="cum-grid" x1={0} x2={960} y1={Y(v)} y2={Y(v)} vectorEffect="non-scaling-stroke" />)}
        <line className="cum-base" x1={0} x2={960} y1={400} y2={400} vectorEffect="non-scaling-stroke" />
        {SERIES.map(([k, , cls]) => <path key={k} className={`cum-line ${cls}`} d={path(s[k] as number[])} vectorEffect="non-scaling-stroke" />)}
      </svg>
      {yt.map((v) => <span key={v} className="cum-yt" style={{ top: `${(Y(v) / 400) * 100}%` }}>{lakh(v, 0)}</span>)}
      {ticks.map(([i, y]) => <span key={y} className="cum-xt" style={{ left: `${(X(i) / 960) * 100}%` }}>{i === 0 ? 'Apr 2024' : y}</span>)}
      {ends.map((e) => <i key={`d-${e.k}`} className={`cum-dot ${e.cls}`} style={{ top: `${e.y0}%` }} aria-hidden />)}
      {ends.map((e) => (
        <span key={e.k} className={`cum-end ${e.cls}`} style={{ top: `${e.y}%` }}>
          <svg className="cum-key" viewBox="0 0 16 4" aria-hidden><line x1={0} y1={2} x2={16} y2={2} /></svg>
          <span className="cum-nm">{e.label}</span>
          <b>{lakh(e.v)}</b>
        </span>
      ))}
    </div>
  )
}

export function ProofStage({ proof, story }: { proof: Proof | null; story: Story | null }) {
  const { outer, pin, height } = useStage('proof', PROOF_STEPS)
  // The pin carries data-step="e1" from mount, so its claim would ink long before anyone sees it: hold the reveal until
  // the stage is actually on screen (data-in), then the time-based ink runs as it arrives.
  useEffect(() => {
    const el = pin.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.toggleAttribute('data-in', true) }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [pin])
  const st = proof?.strategies
  const ci = st?.scenario?.capture_ci as number[] | undefined
  const pr = proof?.paired
  const today = story?.day.plans.scenario?.capture
  const dayLabel = story ? new Date(story.day.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null
  const n = proof?.meta?.n_days as number | undefined
  return (
    <section ref={outer} className="lp-stage" style={{ height }} id="proof" aria-label="The proof">
      <div ref={pin} className="lp-pin lp-proof" data-step="e1" data-seen="e1">
        <div className="lp-frame lp-gridbg">
          <div className="lp-board">
            <div className="pf-e1 at" data-k="e1" style={at(1, 2, 33, 15)}>
              <div className="lp-say">
                <h2 className="lp-claim"><Ink text="It works on days it has never seen." /></h2>
                <p className="lp-sub">{n != null ? `${n} days` : 'Every day'} replayed, each planned the day before and scored at the prices that cleared. The share of the perfect-hindsight profit each approach kept:</p>
              </div>
              <div className="pf-band">
                <StatBand>
                  <StatCell plane className="pf-plane">
                    <span className="pf-fig"><GridNumber value={st ? pct(st.scenario.capture) : null} placeholder="00.0%" cell={BIG} tone="paper" /></span>
                    <span className="meta">PeakShift</span>
                    <p>of perfect-hindsight profit{ci ? `, 95% interval ${pct(ci[0])}–${pct(ci[1])}` : ''}.</p>
                  </StatCell>
                  <StatCell>
                    <span className="pf-fig"><GridNumber value={st ? pct(st.forecast_naive1.capture) : null} placeholder="00.0%" cell={MID} /></span>
                    <span className="meta">Yesterday's prices</span>
                    <p className="lp-cap">Same solver, planned on yesterday's prices: the honest baseline.</p>
                  </StatCell>
                  <StatCell quiet>
                    <span className="pf-fig"><GridNumber value={st ? pct(st.naive_rule.capture) : null} placeholder="00.0%" cell={MID} tone="dim" /></span>
                    <span className="meta">Fixed hours</span>
                    <p className="lp-cap">Charge 11:00–15:00, sell 18:00–22:00.</p>
                  </StatCell>
                </StatBand>
              </div>
              <p className="pf-bridge">
                {dayLabel && today != null ? <>{dayLabel}, the day above: <b>{pct(today)}</b> · </> : null}{n != null ? `all ${n} days` : 'all days'}: <b>{st ? pct(st.scenario.capture) : '—'}</b>
              </p>
            </div>

            <div className="lp-say at" data-k="e2" style={at(1, 2, 33, 3)}>
              <h2 className="lp-claim"><Ink text="Every day adds up." /></h2>
            </div>
            <div data-k="e2" className="lp-e2"><CumLines proof={proof} /></div>
            <div className="pf-gain at" data-k="e2" style={at(26, 5.5, 8, 12.5)}>
              <StatBand vertical>
                <StatCell>
                  <GridNumber value={pr ? `+${rs(pr.vs_rule.mean_rs_per_day)}` : null} placeholder="+₹0,000" cell={GAIN} tone="blue" />
                  <p className="lp-cap">More per day than the fixed rule{pr ? `, 95% interval ${rs(pr.vs_rule.ci[0])}–${rs(pr.vs_rule.ci[1])}; ahead on ${pct(pr.vs_rule.share_days_better)} of days` : ''}.</p>
                </StatCell>
                <StatCell>
                  <GridNumber value={pr ? `+${rs(pr.vs_yesterday.mean_rs_per_day)}` : null} placeholder="+₹000" cell={GAIN} />
                  <p className="lp-cap">More per day than planning on yesterday's prices{pr ? ` (${rs(pr.vs_yesterday.ci[0])}–${rs(pr.vs_yesterday.ci[1])}); ahead on ${pct(pr.vs_yesterday.share_days_better)} of days, by more when the pattern moves` : ''}.</p>
                </StatCell>
              </StatBand>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function IrrBar({ label, foot, irr, tone, i }: { label: string; foot: string; irr: number | null | undefined; tone: string; i: number }) {
  const v = irr == null ? 0 : Math.max(0, irr * 100)
  const full = Math.floor(v)
  return (
    <div className={`lp-irr ${tone}`} style={{ ['--row' as string]: i } as CSSProperties}>
      <div className="lp-irr-label"><b>{label}</b><span>{foot}</span></div>
      <div className="lp-irr-bar" aria-hidden>
        {Array.from({ length: 21 }, (_, k) => (
          <i key={k} className={k < full ? 'on' : k === full ? 'part' : ''}
            style={{ ['--k' as string]: k, ['--part' as string]: k === full ? (v - full).toFixed(2) : 0 } as CSSProperties} />
        ))}
      </div>
      <GridNumber value={irr == null ? null : pct(irr)} placeholder="00.0%" cell={IRR} tone={tone === 'ps' ? 'blue' : 'ink'} className="lp-irr-v" />
    </div>
  )
}

export function Business({ fin, meta, nDays }: { fin: { ps: Finance; rule: Finance } | null; meta: Meta | null; nDays: number | null }) {
  const ref = useInView<HTMLElement>()
  const ps = fin?.ps.mixes, rule = fin?.rule.mixes
  const rate = FIN_DEFAULTS.discountRate
  return (
    <section ref={ref} className="lp-plain lp-biz" id="business" aria-label="The business case">
      <div className="lp-frame lp-gridbg">
        <div className="lp-board">
          <div className="lp-say on at" style={at(1, 2, 33, 4)}>
            <h2 className="lp-claim"><Ink text="The plan decides if it pays." /></h2>
            <p className="lp-sub">Same 1 MW / 2 MWh battery, same costs, same 12 years. Only the way it earns changes. Project IRR, one cell per percentage point:</p>
          </div>
          <div className="lp-irrs at" style={at(1, 6.8, 33, 8)}>
            <div className="lp-hurdle" style={{ ['--h' as string]: rate * 100 } as CSSProperties}>
              <Tag dir="none">{pct(rate, 0)} cost of capital</Tag>
            </div>
            <IrrBar i={0} tone="ps" label="Trade on PeakShift's plan" foot="Merchant: all revenue from the day-ahead spread" irr={ps?.merchant.irr} />
            <IrrBar i={1} tone="mix" label="Half tender, half PeakShift" foot="Hybrid: 50% contracted capacity payment" irr={ps?.hybrid.irr} />
            <IrrBar i={2} tone="mix" label="Tender only" foot="Fixed capacity payment, no trading" irr={ps?.tender.irr} />
            <IrrBar i={3} tone="rule" label="Trade on the fixed rule" foot="Merchant, charging 11–15 and selling 18–22 every day" irr={rule?.merchant.irr} />
          </div>
          <div className="pf-npv at" style={at(1, 15.35, 26, 2.85)}>
            <StatBand>
              <StatCell>
                <GridNumber value={ps ? plus(rsShort(ps.merchant.npv)) : null} placeholder="₹00.0 lakh" cell={NPV} tone="blue" />
                <span className="meta">NPV trading on PeakShift's plan</span>
              </StatCell>
              <StatCell>
                <GridNumber value={rule ? plus(rsShort(rule.merchant.npv)) : null} placeholder="₹00.0 lakh" cell={NPV} />
                <span className="meta">NPV trading on the fixed rule</span>
              </StatCell>
            </StatBand>
          </div>
          <p className="lp-src at" style={at(1, 18.4, 33, 1.6)}>{meta?.assumptions?.join(' ') ?? ''} Merchant revenue from the {nDays != null ? `${nDays}-day ` : ''}backtest, falling 3% a year; O&amp;M 2% of capex a year; {pct(rate, 0)} discount rate.</p>
        </div>
      </div>
    </section>
  )
}

const dayMonthYear = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
const monthYear = (iso?: string) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : null)

export function Cta({ go, meta, nDays }: { go: (page: string) => void; meta: Meta | null; nDays: number | null }) {
  const ref = useInView<HTMLElement>()
  const from = monthYear(meta?.data_start), to = meta?.data_end ? dayMonthYear(meta.data_end) : null
  const test = monthYear(meta?.forecast_start)
  return (
    <section ref={ref} className="lp-plain lp-cta" id="cta" aria-label="Open the console">
      <div className="lp-frame">
        <div className="lp-board">
          <Bracket dark className="pf-cta-frame at" style={at(1, 2.5, 25, 10)}>
            <div className="lp-say on">
              <h2 className="lp-claim"><Ink text="Tomorrow's plan, live." /></h2>
              <p className="lp-sub">The console re-solves any of the {nDays ?? ''} backtest days for any battery size, and shows where every number on this page comes from.</p>
            </div>
            <div className="pf-act">
              <button className="btn on-dark solid" onClick={() => go('plan')}>Open the console <Arrow /></button>
              <button className="btn on-dark" onClick={() => scrollToEl(document.getElementById('beat'))}>Play the game again</button>
              <button className="btn on-dark" onClick={() => scrollToY(0, { duration: 1.6 })}>Back to the start</button>
            </div>
          </Bracket>
          <p className="pf-mark at" style={at(1, 13, 33, 5)} aria-hidden>PeakShift</p>
          <p className="pf-src at" style={at(1, 18.3, 33, 1.5)}>PeakShift · IIM Mumbai Buildathon, 6 December 2026 · Data: IEX day-ahead market, 15-minute clearing prices{from && to ? `, ${from} to ${to}` : ''}{test ? `; backtest from ${test}, every day planned the day before` : ''}.</p>
        </div>
      </div>
    </section>
  )
}
