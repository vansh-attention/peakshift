import { Exhibit } from '../components/Exhibit'
import { Heatmap } from '../components/Heatmap'
import { PriceOnly } from '../components/PriceOnly'
import { api, type Meta } from '../lib/api'
import { longDate, num, pct, rs } from '../lib/format'
import { useAsync } from '../lib/hooks'

export function Market({ meta, go }: { meta: Meta; go: (p: string) => void }) {
  const { data: m } = useAsync(() => api.market(), [])
  const { data: day } = useAsync((s) => api.day(meta.data_end, { power: 1, energy: 2, rte: 0.88, cycles: 1, wear: 500 }, s), [])
  const last = m ? m.values[m.values.length - 1] : null
  const noon = last ? (last[11] + last[12] + last[13] + last[14]) / 4 : null
  const eve = last ? (last[18] + last[19] + last[20]) / 3 : null
  const lo = day ? Math.min(...day.actual) : null
  const hi = day ? Math.max(...day.actual) : null
  return (
    <>
      <header className="page-head">
        <h1>Solar made noon cheap. Evenings still clear at the cap.</h1>
        <span className="meta">IEX day-ahead market · {num(meta.n_days)} days</span>
      </header>
      <p className="lede">
        On <b>{day ? longDate(day.date) : '…'}</b>, power cleared at <b>{rs(lo)}</b> per MWh at its cheapest and{' '}
        <b>{rs(hi)}</b> at its dearest. A battery that buys the trough and sells the peak earns that spread every day,
        <b> if it picks the right blocks</b>. PeakShift forecasts tomorrow's 96 prices, plans the schedule, and proves the rupees on real data.
      </p>
      <Exhibit no="0.1" title={`One day of the market: ${day ? longDate(day.date) : ''}`}
        source="IEX day-ahead market, 15-minute market clearing price."
        notes={<>
          <p><b>{rs(hi! - lo!)}</b> per MWh between the cheapest and dearest block, on a single day.</p>
          {m && <p><b>{pct(m.share_at_cap)}</b> of all 15-minute blocks since April 2022 cleared at the exchange's price cap.</p>}
          <button className="btn" onClick={() => go(day ? `plan?d=${day.date}` : 'plan')}>Plan a battery for this day →</button>
        </>}>
        {day ? <PriceOnly day={day} /> : <div className="skeleton">Loading prices…</div>}
      </Exhibit>
      <Exhibit no="0.2" title="Average price by month and hour: the midday trough deepened as solar grew"
        source="IEX day-ahead market, monthly mean of 15-minute MCP by hour, April 2022 to date."
        notes={noon != null && eve != null && <>
          <p>Latest month: midday (11:00–15:00) averaged <b>{rs(noon)}</b>/MWh; the evening (18:00–21:00) averaged <b>{rs(eve)}</b>/MWh.</p>
          <p>That gap is the battery's raw material. The cap changed from ₹20,000 to ₹10,000/MWh in 2023; the model carries it as a feature.</p>
        </>}>
        {m ? <Heatmap m={m} /> : <div className="skeleton">Loading market…</div>}
      </Exhibit>
    </>
  )
}
