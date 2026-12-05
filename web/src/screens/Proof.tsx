import { BigNumber } from '../components/BigNumber'
import { CumChart } from '../components/CumChart'
import { Exhibit } from '../components/Exhibit'
import type { Proof as P } from '../lib/api'
import { num, pct, rs, rsShort } from '../lib/format'

const ORDER = ['perfect', 'scenario', 'forecast_lgbm', 'forecast_naive1', 'naive_rule'] as const
/** The chart shows the same four lines as the landing; the median forecast sits on PeakShift's line, so it lives in the table. */
const CHART = ['perfect', 'scenario', 'forecast_naive1', 'naive_rule'] as const
const COLORS: Record<string, string> = { perfect: '#5b6472', scenario: 'var(--blue)', forecast_naive1: '#8a93a1', naive_rule: 'var(--discharge)' }
const LABEL_INK: Record<string, string> = { forecast_naive1: '#4f5866', naive_rule: 'var(--discharge-ink)' }

export function Proof({ proof }: { proof: P | null }) {
  if (!proof) return <div className="skeleton">The proof is still being computed (scripts/export_proof.py)</div>
  const S = proof.strategies, lg = S.scenario, m = proof.meta
  const fm = proof.forecast_metrics, dm = proof.dm_tests, pr = proof.paired
  // Claim titles: each exhibit states its finding, computed from the proof (nothing typed in).
  const regs = proof.regimes as { regime: string; capture_lgbm: number; capture_rule: number }[]
  const allAhead = regs.length > 0 && regs.every((r) => r.capture_lgbm > r.capture_rule)
  const worstRule = regs.reduce<(typeof regs)[number] | null>((a, r) => (!a || r.capture_rule < a.capture_rule ? r : a), null)
  return (
    <>
      <header className="page-head">
        <h1>{num(m.n_days)} days the model never saw</h1>
        <span className="meta">Out-of-sample backtest · {m.period[0]} → {m.period[1]} · valued at actual prices</span>
      </header>
      <Exhibit no="2.1" wide title={`PeakShift kept ${pct(lg.capture)} of what hindsight could earn; the fixed-hours rule kept ${pct(S.naive_rule.capture)}`}
        source={<>IEX day-ahead prices. Each day's plan is made the day before (no look-ahead), then valued at the prices that cleared. 1 MW / 2 MWh, 88% round trip, 1 cycle/day, ₹500/MWh wear. Intervals: {m.bootstrap}.</>}
        notes={<div>
          <div className="coords">PeakShift captured</div>
          <BigNumber value={pct(lg.capture)} label="PeakShift captured" />
          <p className="note-inline">of the perfect-hindsight profit · 95% interval {pct(lg.capture_ci[0])}–{pct(lg.capture_ci[1])} · {rsShort(lg.rs_per_mw_year)} per MW-year</p>
          <div className="plane"><b>+{rs(pr.vs_rule.mean_rs_per_day)} a day</b><span>over the fixed-hours rule · 95% CI {rs(pr.vs_rule.ci[0])}–{rs(pr.vs_rule.ci[1])} · ahead on {pct(pr.vs_rule.share_days_better)} of days</span></div>
        </div>}>
        <CumChart dates={proof.series.date} series={CHART.map((k) => ({
          key: k, label: S[k].label.split(' (')[0], values: proof.series[`cum_${k}`], color: COLORS[k], labelColor: LABEL_INK[k],
          width: k === 'scenario' ? 3.5 : 2, dash: k === 'perfect' ? '4 4' : undefined,
        }))} />
      </Exhibit>
      <Exhibit no="2.2" title={`Planning on yesterday's prices already keeps ${pct(S.forecast_naive1.capture)}; the scenario plan adds ${num((lg.capture - S.forecast_naive1.capture) * 100, 1)} points`} full
        source="Moving-block bootstrap (7-day blocks, 2,000 resamples) for 95% intervals.">
        <table className="stat">
          <thead><tr><th>Strategy</th><th>Captured</th><th>95% interval</th><th>₹ per MW-year</th><th>Total ₹ (1 MW)</th></tr></thead>
          <tbody>{ORDER.map((k) => (
            <tr key={k} className={k === 'scenario' ? 'hl' : ''}>
              <td>{S[k].label}</td><td>{pct(S[k].capture)}</td>
              <td>{k === 'perfect' ? '—' : `${pct(S[k].capture_ci[0])} – ${pct(S[k].capture_ci[1])}`}</td>
              <td>{rsShort(S[k].rs_per_mw_year)}</td><td>{rsShort(S[k].total_rs)}</td>
            </tr>))}</tbody>
        </table>
      </Exhibit>
      <div className="grid2">
        <Exhibit no="2.3" title={`LightGBM's errors are ${pct(1 - fm.lgbm_p50.mae / fm.naive1.mae, 0)} smaller than copying yesterday's prices`} full source={<>Same {num(m.n_days)} days, 96 blocks each. Diebold–Mariano: daily mean absolute error, Newey–West variance.</>}>
          <table className="stat">
            <thead><tr><th>Model</th><th>MAE</th><th>RMSE</th></tr></thead>
            <tbody>
              <tr><td>Same block last week</td><td>{num(fm.naive7.mae)}</td><td>{num(fm.naive7.rmse)}</td></tr>
              <tr><td>Same block yesterday</td><td>{num(fm.naive1.mae)}</td><td>{num(fm.naive1.rmse)}</td></tr>
              <tr className="hl"><td>LightGBM quantile (P50)</td><td>{num(fm.lgbm_p50.mae)}</td><td>{num(fm.lgbm_p50.rmse)}</td></tr>
            </tbody>
          </table>
          <p className="note-inline" style={{ marginTop: 12 }}>
            DM test vs yesterday: statistic {num(dm.lgbm_vs_naive1.stat, 1)}, p {dm.lgbm_vs_naive1.p_value < 0.001 ? '< 0.001' : num(dm.lgbm_vs_naive1.p_value, 3)}. Vs last week: {num(dm.lgbm_vs_naive7.stat, 1)}, p {dm.lgbm_vs_naive7.p_value < 0.001 ? '< 0.001' : num(dm.lgbm_vs_naive7.p_value, 3)}. Negative means LightGBM's errors are smaller.
          </p>
        </Exhibit>
        <Exhibit no="2.4" title={`Calibrated, the 80% band covers ${pct(fm.lgbm_p50.coverage_conformal)} of prices; raw, only ${pct(fm.lgbm_p50.coverage_raw)}`} full source="Conformalised quantile regression, rolling 60-day calibration window.">
          <table className="stat">
            <thead><tr><th>Band</th><th>Coverage</th><th>Mean width</th></tr></thead>
            <tbody>
              <tr><td>Raw P10–P90</td><td className="bad">{pct(fm.lgbm_p50.coverage_raw)}</td><td>₹{num(fm.lgbm_p50.width_raw)}</td></tr>
              <tr className="hl"><td>Conformal 80%</td><td className="good">{pct(fm.lgbm_p50.coverage_conformal)}</td><td>₹{num(fm.lgbm_p50.width_conformal)}</td></tr>
            </tbody>
          </table>
          <p className="note-inline" style={{ marginTop: 12 }}>Target 80%. Pinball loss (mean of P10/P50/P90) ₹{num(fm.lgbm_p50.pinball_mean)}; CRPS ≈ ₹{num(fm.lgbm_p50.crps_approx)} (3-quantile approximation).</p>
        </Exhibit>
      </div>
      <Exhibit no="2.5" title={allAhead && worstRule ? `Ahead of the fixed rule in every regime; the rule falls to ${pct(worstRule.capture_rule)} on ${worstRule.regime.toLowerCase()}` : "Where it wins and where it doesn't"} full source="Cap day: at least one block cleared at the exchange price cap.">
        <table className="stat">
          <thead><tr><th>Regime</th><th>Days</th><th>Median forecast → LP</th><th>Yesterday → LP</th><th>Fixed rule</th><th>MAE</th></tr></thead>
          <tbody>{proof.regimes.map((r: Record<string, number | string>) => (
            <tr key={r.regime as string}><td>{r.regime}</td><td>{num(r.days as number)}</td><td>{pct(r.capture_lgbm as number)}</td>
              <td>{pct(r.capture_naive1 as number)}</td><td>{pct(r.capture_rule as number)}</td><td>₹{num(r.mae_lgbm as number)}</td></tr>))}</tbody>
        </table>
      </Exhibit>
      <Exhibit no="2.6" title="Honest caveats" full>
        <div className="margin-notes">{proof.notes.map((n: string) => <p key={n}>{n}</p>)}</div>
      </Exhibit>
    </>
  )
}
