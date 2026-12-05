import './day.css'
import { lazy, Suspense, useRef, type CSSProperties, type ReactNode } from 'react'
import { Bracket } from '../components/Bracket'
import { GridNumber } from '../components/GridNumber'
import { Arrow, Tag } from '../components/Tag'
import { longDate, num, pct, rs } from '../lib/format'
import { useStage, useStageEffect, useStageValue, type StageState } from '../lib/scroll'
import { Ink } from './Ink'
import { CAP_RS, DAY_STEPS } from './story'
import { at, signed } from './layout'
import type { Story } from './useStoryData'

const B5 = DAY_STEPS.findIndex((s) => s[0] === 'b5')
/** Block reached by the B5 playhead (scrub completes at 85% of the step). */
const playBlock = (s: StageState) => (s.step < B5 ? 0 : s.step > B5 ? 96 : Math.min(96, Math.floor(Math.min(1, s.sp / 0.85) * 96)))
const FIG = 'calc(var(--c) / 4.5)'
/** The hero's x-ray battery container (three.js): its own chunk, so the first paint never waits for it. */
const Battery3D = lazy(() => import('./Battery3D'))

function Fig({ k, value, placeholder, sup, children, tone = 'ink', animate = true }: {
  k: string; value: string | null | undefined; placeholder: string; sup?: string; children: ReactNode; tone?: 'ink' | 'blue'; animate?: boolean
}) {
  return (
    <div className="lp-fig at" data-k={k} style={at(26, 6, 9, 5)}>
      <GridNumber value={value} placeholder={placeholder} sup={sup} cell={FIG} tone={tone} animate={animate} />
      <p className="lp-cap">{children}</p>
    </div>
  )
}

function Running({ story }: { story: Story | null }) {
  const b = useStageValue('day', playBlock, 0)
  const v = story ? story.cum[b] : null
  return (
    <Fig k="b5" value={v == null ? null : signed(v)} placeholder="₹00,000" animate={false}>
      Net cash so far, after wear, for a 1 MW / 2 MWh battery that knew the day's prices in advance.
    </Fig>
  )
}

function Curve({ story }: { story: Story | null }) {
  if (!story) return <div className="lp-curve at" style={at(1, 8, 24, 3)} />
  const { day, min, minAt } = story
  const ymax = Math.max(CAP_RS, ...(day.hi80 ?? [0])) * 1.04
  const Y = (v: number) => 120 - (v / ymax) * 114
  const step = (a: number[]) => a.map((v, b) => `${b ? `V${Y(v).toFixed(1)}` : `M0,${Y(v).toFixed(1)}`}H${(b + 1) * 10}`).join('')
  const band = day.lo80 && day.hi80
    ? `${step(day.hi80)}V${Y(day.lo80[95]).toFixed(1)}${[...day.lo80].reverse().map((_, j) => `H${(95 - j) * 10}${j < 95 ? `V${Y(day.lo80![94 - j]).toFixed(1)}` : ''}`).join('')}Z`
    : null
  const pctY = (v: number) => `${(Y(v) / 120) * 100}%`
  return (
    <div className="lp-curve at" style={at(1, 8, 24, 3)}>
      <svg viewBox="0 0 960 120" preserveAspectRatio="none" aria-hidden>
        {band && <path className="cv-band" d={band} />}
        <line className="cv-cap" x1={0} x2={960} y1={Y(CAP_RS)} y2={Y(CAP_RS)} vectorEffect="non-scaling-stroke" />
        {day.p50 && <path className="cv-p50" d={step(day.p50)} vectorEffect="non-scaling-stroke" />}
        <path className="cv-actual" d={step(day.actual)} pathLength={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="cv-unit">₹/MWh</span>
      {/* The trough: a drawn square on the curve, named by a teal tag that points down at it (flips left late in the day). */}
      <span className="cv-trough" style={{ left: `${((minAt + 0.5) / 96) * 100}%`, top: pctY(min) }}>
        <i />
        <Tag dir="down" tone="teal" className={minAt > 76 ? 'flip' : undefined}>{day.time[minAt]} · {rs(min)}</Tag>
      </span>
      <Tag dir="down" tone="coral" className="cv-caplabel" style={{ top: pctY(CAP_RS) }}>{rs(CAP_RS)} ceiling</Tag>
      {band && <span className="cv-bandlabel">80% forecast band, made the day before</span>}
    </div>
  )
}

function Cells({ story }: { story: Story | null }) {
  const day = story?.day
  const pw = day ? Math.max(day.battery.power_mw, 1e-6) : 1
  const cheap = new Set(story?.cheap ?? [])
  const cap = new Set(story?.cap ?? [])
  const sc = day?.plans.scenario
  return (
    <div className="lp-cells at" style={at(1, 11, 24, 4)} role="img"
      aria-label="The day as 96 fifteen-minute cells: 24 hour columns by 4 quarter-hour rows">
      {/* The specimen's viewfinder: ground handles on the hero field, ink handles from the first price on (day.css). */}
      <Bracket className="lp-daybk" />
      {Array.from({ length: 96 }, (_, i) => {
        const cls = ['lp-cell']
        const style: Record<string, string | number> = { '--i': i, '--j': (i * 37) % 96, gridColumn: Math.floor(i / 4) + 1, gridRow: (i % 4) + 1 }
        if (story && day) {
          cls.push(`s${story.bins[i]}`)
          if (story.fbins) cls.push(`f${story.fbins[i]}`)
          if (cheap.has(i)) cls.push('cheap')
          if (cap.has(i)) cls.push('cap')
          const p = day.plans.perfect
          if (p.discharge[i] > 1e-6) { cls.push('sell'); style['--lv'] = p.discharge[i] / pw }
          else if (p.charge[i] > 1e-6) { cls.push('buy'); style['--lv'] = p.charge[i] / pw }
          if (sc) {
            if (sc.discharge[i] > 1e-6) { cls.push('psell'); style['--lvs'] = sc.discharge[i] / pw }
            else if (sc.charge[i] > 1e-6) { cls.push('pbuy'); style['--lvs'] = sc.charge[i] / pw }
          }
        }
        return <i key={i} className={cls.join(' ')} style={style as CSSProperties} />
      })}
    </div>
  )
}

function Battery({ story }: { story: Story | null }) {
  const box = useRef<HTMLDivElement>(null)
  const stored = useRef<HTMLElement>(null)
  const doing = useRef<HTMLElement>(null)
  useStageEffect('day', (s) => {
    const el = box.current
    if (!el || !story) return
    const bat = story.day.battery, p = story.day.plans.perfect
    const b = playBlock(s)
    const lo = bat.soc_min * bat.energy_mwh
    const soc = b === 0 ? bat.soc_start * bat.energy_mwh : p.soc[b - 1]
    const usable = bat.energy_mwh * (bat.soc_max - bat.soc_min)
    el.style.setProperty('--fill', Math.max(0, Math.min(1, (soc - lo) / usable)).toFixed(3))
    if (stored.current) stored.current.textContent = `${num(Math.max(0, soc - lo), 2)} of ${num(usable, 1)} MWh`
    if (doing.current) {
      const i = Math.min(95, b)
      doing.current.textContent = b >= 96 ? 'Day settled' : p.charge[i] > 1e-6 ? `${story.day.time[i]} buying` : p.discharge[i] > 1e-6 ? `${story.day.time[i]} selling` : `${story.day.time[i]} waiting`
    }
  })
  return (
    <>
      <div ref={box} className="lp-battery at" data-k="b5" style={at(26, 11, 3, 4)} aria-hidden>
        {Array.from({ length: 8 }, (_, k) => <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />)}
      </div>
      <div className="lp-batlabel at" data-k="b5" style={at(29.5, 11, 5.5, 4)}>
        <span>Stored</span><b ref={stored}>—</b>
        <span>Now</span><b ref={doing}>—</b>
      </div>
    </>
  )
}

export function DayStage({ story, capShare, sinceYear, longRun, nDays, go, onPlay }: {
  story: Story | null; capShare: number | null; sinceYear: string | null; longRun: number | null; nDays: number | null
  go: (page: string) => void; onPlay: () => void
}) {
  const { outer, pin, height } = useStage('day', DAY_STEPS)
  const day = story?.day
  const sc = day?.plans.scenario
  const spread = story ? story.max - story.min : null
  const claims: { k: string; claim: string; sub: ReactNode }[] = [
    { k: 'b1', claim: 'Tomorrow is sold in quarter-hours.', sub: <>India's power exchange (IEX) clears a separate price for every 15 minutes of the next day. This is {day ? longDate(day.date) : 'one real day'}.</> },
    { k: 'b2', claim: 'Each cell is a price.', sub: <>Darker cells cost more. The line above is the same day, block by block.</> },
    { k: 'b3', claim: 'Solar floods noon.', sub: <>Midday solar drives prices to the floor: the cheapest hours to fill a battery.</> },
    { k: 'b4', claim: 'Peaks hit the cap.', sub: <>Morning and evening demand outruns supply, and prices run into the exchange's ceiling.</> },
    { k: 'b5', claim: 'A battery moves energy through time.', sub: <>Buy in the cheap blocks, store the energy, sell it into the dear ones.</> },
    { k: 'b6', claim: 'But you must choose a day early.', sub: <>Bids close the day before. Tomorrow's prices are only a forecast, and each block is a choice: buy, sell or wait.</> },
    { k: 'b7', claim: 'That choice is battery optimisation.', sub: <>PeakShift forecasts the range of tomorrow's prices, then a solver picks the plan that earns most across that range.</> },
  ]
  return (
    <section ref={outer} className="lp-stage" style={{ height }} id="story" aria-label="What battery optimisation means">
      <div ref={pin} className="lp-pin lp-day" data-step="a" data-seen="a">
        <Suspense fallback={null}><Battery3D story={story} /></Suspense>
        <div className="lp-frame lp-gridbg">
          <div className="lp-board">
            <div className="lp-hero at" data-k="a" style={at(1, 1.5, 33.5, 8)}>
              <h1 className="lp-claim lp-claim-hero">
                <span>Buy the noon.</span>{' '}<span>Sell the evening.</span>{' '}<span className="hl">Decide a day early.</span>
              </h1>
              <p className="lp-sub">PeakShift plans when a grid battery should charge and discharge on India's power exchange: a day ahead, in 96 fifteen-minute blocks, scored at the prices that actually cleared.</p>
            </div>
            <div className="lp-vocab at" data-k="a" style={at(26, 11, 9, 4)}>
              <p>In every block the battery can</p>
              <span><i className="sw-buy" /><b>Buy</b> <small>charge from the grid</small></span>
              <span><i className="sw-sell" /><b>Sell</b> <small>discharge into it</small></span>
              <span><i className="sw-wait" /><b>Wait</b></span>
            </div>
            <div className="lp-hero-act at" data-k="a" style={at(1, 16.5, 33, 2)}>
              <button className="btn on-dark solid" onClick={onPlay}>Beat the algorithm</button>
              <button className="btn on-dark" onClick={() => go('plan')}>Open the console</button>
              <span className="lp-cue"><Arrow dir="down" />Scroll, or press PgDn, to see one real day</span>
            </div>

            {claims.map((c) => (
              <div key={c.k} className="lp-say at" data-k={c.k} style={at(1, 2, 33, 6)}>
                <h2 className="lp-claim"><Ink text={c.claim} /></h2>
                <p className="lp-sub">{c.sub}</p>
              </div>
            ))}

            <Fig k="b1" value={day ? '96' : null} placeholder="96">Prices for one day: one auction for every 15-minute block.</Fig>
            <Fig k="b2" value={spread == null ? null : rs(spread)} placeholder="₹0,000">Between the cheapest and the dearest block, per MWh.</Fig>
            <Fig k="b3" value={story ? rs(story.min) : null} placeholder="₹0,000" tone="blue">At {day ? day.time[story!.minAt] : '—'}, the cheapest block of the day, per MWh.</Fig>
            <Fig k="b4" value={story ? `${story.cap.length}/96` : null} placeholder="00/96">
              Blocks that cleared at the {rs(CAP_RS)}/MWh ceiling.{capShare != null && sinceYear ? <> Since {sinceYear}, {pct(capShare)} of all blocks have.</> : null}
            </Fig>
            <Running story={story} />
            <Fig k="b6" value={story ? `${story.combos.mant}×10` : null} sup={story?.combos.exp} placeholder="0.0×10">
              Possible plans for one day: three choices in each of 96 blocks, made before any price is known.
            </Fig>
            <Fig k="b7" value={sc ? rs(sc.net_rs) : null} placeholder="₹00,000" tone="blue">
              PeakShift's plan for this day, made the day before: {pct(sc?.capture)} of perfect hindsight.{longRun != null && nDays != null ? <> Over {nDays} days: {pct(longRun)}.</> : null}
            </Fig>

            <Curve story={story} />
            <div className="lp-qlabels at" style={at(0, 11, 1, 4)} aria-hidden>
              {[':00', ':15', ':30', ':45'].map((q) => <span key={q}>{q}</span>)}
            </div>
            <Cells story={story} />
            {/* After the cells, so the 1px playhead reads across the curve and the grid alike. */}
            <div className="lp-playhead at" data-k="b5" style={at(1, 8, 24, 7)} aria-hidden><i /></div>
            <div className="lp-hours at" style={at(1, 15, 24, 1)} aria-hidden>
              {Array.from({ length: 9 }, (_, h) => <span key={h} style={{ left: `${(h * 3 / 24) * 100}%` }}>{String(h * 3).padStart(2, '0')}</span>)}
            </div>
            <Battery story={story} />

            <div className="lp-legend at" style={at(1, 16.5, 33, 1)}>
              <span data-k="b5"><i className="sw-buy" />Buy (charge)</span>
              <span data-k="b5"><i className="sw-sell" />Sell (discharge)</span>
              <span data-k="b6"><i className="sw-dash" />PeakShift's plan, made the day before</span>
              <span data-k="b6"><i className="sw-band" />80% forecast band</span>
              <span data-k="b7"><i className="sw-buy" />Bought</span>
              <span data-k="b7"><i className="sw-sell" />Sold</span>
              {story && <span data-k="b7" className="lp-ms">Five schedules solved and valued in {num(story.ms)} ms on this machine</span>}
            </div>
            <p className="lp-src at" data-k="b1 b2 b3 b4 b5 b6 b7" style={at(1, 18, 33, 1)}>
              IEX day-ahead market, 15-minute clearing prices{day ? `, ${longDate(day.date)}` : ''}. Plans by linear program (HiGHS) for a 1 MW / 2 MWh battery, 88% round trip, ₹500/MWh wear; valued at the prices that cleared.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
