import type { ReactNode } from 'react'
import type { LongRun, SimResult } from './gameApi'
import { pct1, rsSigned } from './fmt'
import { verdict } from './verdict'

type Props = {
  sim: SimResult
  longrun: LongRun | null
  onReplay: () => void
  onAnother: () => void
  onRandom: () => void
  onPlan: () => void
}

/** Rupee amounts and percentages inside a sentence, set in bold so they carry on a projector. */
const FIGURE = /(−?₹[\d,]+|−?\d+(?:\.\d+)?%)/
function boldFigures(text: string): ReactNode[] {
  return text.split(FIGURE).map((s, i) => (i % 2 ? <b key={i} className="n">{s}</b> : s))
}

/** "86.4%" over "of hindsight": the share is the number a judge reads, so it gets the big line. */
function Kept({ capture, ceiling }: { capture: number | null; ceiling?: boolean }) {
  if (capture == null) return <span className="c">no profit possible</span>
  return (
    <span className="c">
      <b>{ceiling ? '100%' : pct1(capture)}</b>
      {ceiling ? 'the ceiling' : 'of hindsight'}
    </span>
  )
}

export function Results({ sim, longrun, onReplay, onAnother, onRandom, onPlan }: Props) {
  const v = verdict(sim, longrun)
  const { you, scenario, perfect, naive_rule } = sim.plans
  return (
    <div className="gm-results">
      <div className={`gm-plane ${v.tone}`}>
        <b className="h">{v.head}</b>
        <span className="t">{boldFigures(v.body)}</span>
      </div>
      <div className="gm-figs">
        <div className="gm-fig you">
          <span className="k">You</span>
          <span className="v">{rsSigned(you.net_rs)}</span>
          <Kept capture={you.capture} />
        </div>
        <div className="gm-fig ps">
          <span className="k">PeakShift</span>
          <span className="v">{rsSigned(scenario.net_rs)}</span>
          <Kept capture={scenario.capture} />
        </div>
        <div className="gm-fig">
          <span className="k">Perfect hindsight</span>
          <span className="v">{rsSigned(perfect.net_rs)}</span>
          <Kept capture={perfect.capture} ceiling />
        </div>
        <div className="gm-fig">
          <span className="k"><span className="nw">Fixed-hours</span> rule</span>
          <span className="v">{rsSigned(naive_rule.net_rs)}</span>
          <Kept capture={naive_rule.capture} />
          <span className="c rule"><span>charge 11–15,</span> <span>sell 18–22</span></span>
        </div>
      </div>
      <div className="gm-actions">
        <button type="button" className="gm-btn a-replay" onClick={onReplay}>Replay</button>
        <button type="button" className="gm-btn a-another" onClick={onAnother}>Try another day</button>
        <button type="button" className="gm-btn a-random" onClick={onRandom}>Random day</button>
        <button type="button" className="gm-btn primary a-plan" onClick={onPlan}>See how it plans →</button>
      </div>
    </div>
  )
}
