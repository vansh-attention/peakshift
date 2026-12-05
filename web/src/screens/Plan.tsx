import { useEffect, useState } from 'react'
import { Exhibit } from '../components/Exhibit'
import { BigNumber } from '../components/BigNumber'
import { DayGrid } from '../components/DayGrid'
import { PlanChart } from '../components/PlanChart'
import { StratBars } from '../components/StratBars'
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

/** Fallback when the API has no demo day: a typical out-of-sample day (PeakShift 97.8% vs the 977-day 97.7%). */
const CONSOLE_DAY = '2024-09-11'
const inRange = (d: string | undefined, meta: Meta) => !!d && d >= meta.forecast_start && d <= meta.forecast_end

export function Plan({ meta, date: linked }: { meta: Meta; date?: string }) {
  const [date, setDate] = useState(() => [linked, meta.demo_day, CONSOLE_DAY].find((d) => inRange(d, meta)) ?? meta.forecast_end)
  useEffect(() => { if (linked && inRange(linked, meta)) setDate(linked) }, [linked, meta])
  const [power, setPower] = useState(1)
  const [energy, setEnergy] = useState(2)
  const [rte, setRte] = useState(0.88)
  const [cycles, setCycles] = useState(1)
  const [wear, setWear] = useState(500)
  const [sel, setSel] = useState<Key>('scenario')
  const [hb, setHb] = useState<number | null>(null)
  const { data: day, error, loading } = useAsync(
    (signal) => api.day(date, { power, energy, rte, cycles, wear }, signal),
    [date, power, energy, rte, cycles, wear], 40)

  const plans = day?.plans
  const shown: Key = plans && !plans[sel] ? 'perfect' : sel
  const plan = plans?.[shown] as PlanT | undefined
  const label = STRATS.find((s) => s.key === shown)!.label
  const fc = plans?.scenario, nv = plans?.naive_rule
  const gap = plan && nv ? Math.round(plan.net_rs) - Math.round(nv.net_rs) : null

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
              {gap != null && shown !== 'naive_rule' ? (
                // The earned gap, rounded first so the printed arithmetic adds up (₹10,284 − ₹6,216 = +₹4,068).
                <div className={`plane${gap < 0 ? ' ink' : ''}`}>
                  <b>{gap < 0 ? '−' : '+'}{rs(Math.abs(gap))}</b>
                  <span>{gap < 0 ? 'behind' : 'over'} the fixed-hours rule ({rs(nv!.net_rs)}) · {pct(plan.capture)} of perfect hindsight</span>
                </div>
              ) : <div className="plane ink"><b>{pct(plan.capture)}</b><span>of perfect hindsight{plans?.perfect ? ` (${rs(plans.perfect.net_rs)})` : ''}</span></div>}
              <StratBars selected={shown} onSelect={(k) => setSel(k as Key)} perfect={plans?.perfect?.net_rs ?? null}
                rows={STRATS.filter((s) => s.key !== 'perfect' && plans?.[s.key]).map((s) => ({
                  key: s.key, label: s.label, foot: s.foot, net: plans![s.key]!.net_rs, capture: plans![s.key]!.capture,
                }))} />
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
            <DayGrid day={day} plan={plan} rule={nv} hb={hb} onHover={setHb} />
            <PlanChart day={day} plan={plan} hb={hb} />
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
