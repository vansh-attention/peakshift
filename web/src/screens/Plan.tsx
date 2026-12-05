import { useState } from 'react'
import { Exhibit } from '../components/Exhibit'
import { BigNumber } from '../components/BigNumber'
import { DayGrid } from '../components/DayGrid'
import { PlanChart } from '../components/PlanChart'
import { api, type Meta, type Plan as PlanT } from '../lib/api'
import { longDate, num, pct, rs } from '../lib/format'
import { useAsync } from '../lib/hooks'

type Key = 'scenario' | 'forecast' | 'yesterday' | 'naive_rule' | 'perfect'
const STRATS: { key: Key; label: string; foot: string }[] = [
  { key: 'scenario', label: 'PeakShift plan', foot: 'P10/P50/P90 scenarios → LP schedule' },
  { key: 'forecast', label: 'Median forecast only', foot: 'LightGBM P50 → LP schedule' },
  { key: 'yesterday', label: "Yesterday's prices", foot: 'Same LP, planned on D-1 prices' },
  { key: 'naive_rule', label: 'Fixed-hours rule', foot: 'Charge 11:00–15:00, sell 18:00–22:00' },
  { key: 'perfect', label: 'Perfect hindsight', foot: 'Upper bound: knows the real prices' },
]

function Range({ id, label, value, min, max, step, fmt, onChange }: {
  id: string; label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void
}) {
  const fill = `${((value - min) / (max - min)) * 100}%`
  return (
    <div className="ctl">
      <label htmlFor={id}>{label}<output htmlFor={id}>{fmt(value)}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: fill }}
        onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}

export function Plan({ meta }: { meta: Meta }) {
  const [date, setDate] = useState(meta.forecast_end)
  const [power, setPower] = useState(1)
  const [energy, setEnergy] = useState(2)
  const [rte, setRte] = useState(0.88)
  const [cycles, setCycles] = useState(1)
  const [wear, setWear] = useState(500)
  const [sel, setSel] = useState<Key>('scenario')
  const { data: day, error, loading } = useAsync(
    (signal) => api.day(date, { power, energy, rte, cycles, wear }, signal),
    [date, power, energy, rte, cycles, wear], 120)

  const plans = day?.plans
  const shown: Key = plans && !plans[sel] ? 'perfect' : sel
  const plan = plans?.[shown] as PlanT | undefined
  const label = STRATS.find((s) => s.key === shown)!.label
  const fc = plans?.scenario, nv = plans?.naive_rule

  return (
    <>
      <header className="page-head">
        <h1>Plan for {longDate(date)}</h1>
        <span className="meta">Forecast made the day before · 96 × 15-min blocks · IEX day-ahead</span>
      </header>

      <div className="toolbar">
        <div className="ctl">
          <label htmlFor="date">Delivery day</label>
          <input id="date" type="date" value={date} min={meta.forecast_start} max={meta.forecast_end}
            onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <Range id="pw" label="Power" value={power} min={0.5} max={10} step={0.5} fmt={(v) => `${num(v, 1)} MW`} onChange={setPower} />
        <Range id="en" label="Energy" value={energy} min={0.5} max={20} step={0.5} fmt={(v) => `${num(v, 1)} MWh`} onChange={setEnergy} />
        <Range id="rte" label="Round trip" value={rte} min={0.75} max={0.95} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={setRte} />
        <Range id="cy" label="Cycles / day" value={cycles} min={0.5} max={2} step={0.5} fmt={(v) => num(v, 1)} onChange={setCycles} />
        <Range id="wr" label="Wear cost" value={wear} min={0} max={2000} step={50} fmt={(v) => `₹${num(v)}/MWh`} onChange={setWear} />
        <span className={`stamp ${error ? 'err' : loading ? 'planning' : 'settled'}`} role="status">
          {error ? 'No plan' : loading ? 'Re-planning' : 'Settled at actual'}
        </span>
      </div>

      {error && <p className="error">Couldn't plan this day: {error}. Pick another date, or check the API is running on port 8000.</p>}

      {day && plan ? (
        <Exhibit no="1.1" wide title="The day as 96 cells: what the battery buys and sells"
          source={<>IEX day-ahead market, 15-minute clearing prices (MCP). Forecast: LightGBM quantile model with a conformal 80% band, made with data up to the day before. Schedule: linear program solved by HiGHS, re-solved live for these settings; every rupee valued at the prices that actually cleared.</>}
          notes={
            <div>
              <div className="coords">{label} · valued at actual prices</div>
              <BigNumber value={rs(plan.net_rs)} label={label} />
              {fc && shown === 'scenario' && plans?.perfect && nv ? (
                <div className="plane">
                  <b>{pct(fc.capture)} captured</b>
                  <span>of the perfect-hindsight {rs(plans.perfect.net_rs)} · fixed-hours rule {rs(nv.net_rs)}</span>
                </div>
              ) : <div className="plane" style={{ background: 'var(--ink)' }}><b>{pct(plan.capture)} captured</b><span>of perfect hindsight</span></div>}
              <div className="figs">
                {STRATS.filter((s) => plans?.[s.key]).map((s) => {
                  const p = plans![s.key]!
                  return (
                    <button key={s.key} className="fig" aria-pressed={shown === s.key} onClick={() => setSel(s.key)}>
                      <span className="k"><span>{s.label}</span><span className="cap">{pct(p.capture)}</span></span>
                      <span className="v" style={{ fontSize: 30 }}>{rs(p.net_rs)}</span>
                      <span className="f">{s.foot}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          }>
          <div className="legend" aria-hidden>
            <span><i className="sw line" />Actual price</span>
            {day.has_forecast && <span><i className="sw band" />80% forecast band</span>}
            {day.has_forecast && <span><i className="sw dash" style={{ borderColor: 'var(--blue)' }} />Forecast (P50)</span>}
            <span><i className="sw buycell" />Buy (charge)</span>
            <span><i className="sw sellcell" />Sell (discharge)</span>
          </div>
          <div className={`dim-load${loading ? ' loading' : ''}`}>
            <PlanChart day={day} plan={plan} />
            <DayGrid day={day} plan={plan} />
          </div>
          {fc && nv && (
            <p className="lede">
              Planned the day before and valued at the prices that actually cleared, the PeakShift plan earns <b>{rs(fc.net_rs)}</b> net of wear:{' '}
              <b>{rs(fc.net_rs - nv.net_rs)}</b> more than the fixed-hours rule. Click a strategy to see its 96 cells.
            </p>
          )}
          {!day.has_forecast && <p className="note-inline">No out-of-sample forecast exists for this date (forecasts start {meta.forecast_start}); showing hindsight and the fixed rule only.</p>}
        </Exhibit>
      ) : !error && <div className="skeleton">Solving the day…</div>}
    </>
  )
}
