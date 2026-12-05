import { HBars } from '../components/Bars'
import { Exhibit } from '../components/Exhibit'
import type { Proof as P } from '../lib/api'
import { num, pct } from '../lib/format'

export function Thinks({ proof }: { proof: P | null }) {
  if (!proof) return <div className="skeleton">Model details load with the proof</div>
  const fm = proof.forecast_metrics.lgbm_p50, rk = proof.rank_metrics, S = proof.strategies
  const steps = [
    { n: '01', t: 'Data', d: 'IEX day-ahead clearing prices, 96 blocks a day since April 2022', v: `${num(proof.meta.n_days)} test days` },
    { n: '02', t: 'Features', d: 'Known the day before: yesterday, last week, 7-day block stats, calendar, price cap', v: '16 features' },
    { n: '03', t: 'Quantile forecast', d: 'LightGBM, one model each for P10 / P50 / P90, retrained monthly', v: `MAE ₹${num(fm.mae)}` },
    { n: '04', t: 'Conformal band', d: 'Rolling 60-day calibration widens the band until it really holds 80%', v: `${pct(fm.coverage_conformal)} coverage` },
    { n: '05', t: 'Optimiser', d: 'Linear program on the expected price across P10/P50/P90 scenarios: maximise ₹ within power, energy, efficiency, cycles', v: 'HiGHS · ~8 ms/day' },
    { n: '06', t: 'Valuation', d: 'Plan valued at the prices that actually cleared, against hindsight', v: `${pct(S.scenario.capture)} captured` },
  ]
  return (
    <>
      <header className="page-head">
        <h1>Forecast → optimise → prove</h1>
        <span className="meta">What each model does, and the evidence for it</span>
      </header>
      <Exhibit no="3.1" title="The pipeline, with its measured numbers" full>
        <ol className="pipeline">{steps.map((s) => (
          <li key={s.n}><span className="pl-n">{s.n}</span><b>{s.t}</b><span className="pl-d">{s.d}</span><span className="pl-v">{s.v}</span></li>
        ))}</ol>
      </Exhibit>
      <div className="grid2">
        <Exhibit no="3.2" title="What the forecaster leans on" full source="LightGBM gain importance, P50 model trained before 1 Oct 2025.">
          <HBars rows={proof.feature_importance.slice(0, 8).map((f: { feature: string; share: number }) => ({ label: f.feature, low: f.share }))} fmt={(v) => pct(v, 0)} />
        </Exhibit>
        <Exhibit no="3.3" title="Take a signal away: what breaks" full source={proof.ablation.split}>
          <table className="stat">
            <thead><tr><th>Model</th><th>MAE</th><th>Captured</th></tr></thead>
            <tbody>{proof.ablation.rows.map((r: { model: string; mae: number; capture: number }, i: number) => (
              <tr key={r.model} className={i === 0 ? 'hl' : ''}><td>{r.model}</td><td>₹{num(r.mae)}</td><td>{pct(r.capture)}</td></tr>))}</tbody>
          </table>
        </Exhibit>
      </div>
      <Exhibit no="3.4" title="Why 'yesterday' is already strong: the optimiser needs the ranking, not the level" full
        source="Per day: Spearman rank correlation of forecast vs actual block prices; overlap of the 8 cheapest and 8 dearest blocks. Averaged over the test days.">
        <table className="stat">
          <thead><tr><th>Forecast</th><th>Rank correlation</th><th>Dearest-8 hit rate</th><th>Cheapest-8 hit rate</th><th>Profit captured</th></tr></thead>
          <tbody>
            <tr><td>Same block last week</td><td>{num(rk.naive7.spearman, 3)}</td><td>{pct(rk.naive7.top_hit, 0)}</td><td>{pct(rk.naive7.bottom_hit, 0)}</td><td>—</td></tr>
            <tr><td>Same block yesterday</td><td>{num(rk.naive1.spearman, 3)}</td><td>{pct(rk.naive1.top_hit, 0)}</td><td>{pct(rk.naive1.bottom_hit, 0)}</td><td>{pct(S.forecast_naive1.capture)}</td></tr>
            <tr className="hl"><td>LightGBM P50</td><td>{num(rk.p50.spearman, 3)}</td><td>{pct(rk.p50.top_hit, 0)}</td><td>{pct(rk.p50.bottom_hit, 0)}</td><td>{pct(S.forecast_lgbm.capture)} ({pct(S.scenario.capture)} as scenario plan)</td></tr>
          </tbody>
        </table>
        <p className="lede">The optimiser only has to know <b>which</b> blocks are cheapest and dearest. Yesterday's shape already gets most of that right, which is why a naive plan captures {pct(S.forecast_naive1.capture)}, and LightGBM's ranking is barely better. Its edge is elsewhere: fewer large misses (the Diebold–Mariano test above) and calibrated quantiles, which let the scenario plan reach <b>{pct(S.scenario.capture)}</b>. Dearest-8 hit rates are depressed on cap days, where many blocks tie at ₹10,000 and any of them is equally good.</p>
      </Exhibit>
    </>
  )
}
