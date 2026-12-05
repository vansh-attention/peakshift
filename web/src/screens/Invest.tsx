import { useEffect, useRef, useState } from 'react'
import { HBars } from '../components/Bars'
import { Exhibit } from '../components/Exhibit'
import { api, type Proof } from '../lib/api'
import { FIN_DEFAULTS, financeBody, merchantLakh } from '../lib/assumptions'
import { num, pct, rsShort } from '../lib/format'
import { useAsync } from '../lib/hooks'

function Field({ id, label, value, min, max, step, fmt, onChange }: {
  id: string; label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void
}) {
  return (
    <div className="ctl" style={{ minWidth: 190 }}>
      <label htmlFor={id}>{label}<output htmlFor={id}>{fmt(value)}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}

const MIXES = [
  { k: 'merchant', label: 'Merchant', foot: 'Trade the day-ahead spread' },
  { k: 'tender', label: 'Tender', foot: 'Fixed capacity payment' },
  { k: 'hybrid', label: 'Hybrid', foot: 'Part contracted, part traded' },
] as const

export function Invest({ proof }: { proof: Proof | null }) {
  const backtestRev = proof?.strategies?.scenario?.rs_per_mw_year as number | undefined
  // Same defaults as the landing's business beat (lib/assumptions), so both show the same IRRs.
  const [capex, setCapex] = useState(FIN_DEFAULTS.capexCrPerMwh)
  const [vgf, setVgf] = useState(FIN_DEFAULTS.vgfLakhPerMwh)
  const [merchant, setMerchant] = useState(() => merchantLakh(backtestRev))
  const [tender, setTender] = useState(FIN_DEFAULTS.tenderLakhPerMwMonth)
  const [share, setShare] = useState(FIN_DEFAULTS.contractedShare)
  const [rate, setRate] = useState(FIN_DEFAULTS.discountRate)
  // The proof can arrive after this screen mounts: adopt the backtest revenue unless the slider was moved.
  const touched = useRef(false)
  useEffect(() => { if (backtestRev && !touched.current) setMerchant(merchantLakh(backtestRev)) }, [backtestRev])
  const body = financeBody(merchant, {
    capexCrPerMwh: capex, vgfLakhPerMwh: vgf, tenderLakhPerMwMonth: tender, contractedShare: share, discountRate: rate,
  })
  const { data, error, loading } = useAsync(() => api.finance(body), [capex, vgf, merchant, tender, share, rate], 60)
  const best = data ? MIXES.reduce((a, b) => (data.mixes[b.k].npv > data.mixes[a.k].npv ? b : a)) : null
  return (
    <>
      <header className="page-head">
        <h1>Does a battery pay, and should it trade or sign a tender?</h1>
        <span className="meta">1 MW / 2 MWh · 12-year life · all inputs adjustable</span>
      </header>
      <div className="toolbar">
        <Field id="cx" label="Capex" value={capex} min={0.4} max={2} step={0.05} fmt={(v) => `₹${num(v, 2)} Cr/MWh`} onChange={setCapex} />
        <Field id="vg" label="VGF grant" value={vgf} min={0} max={30} step={1} fmt={(v) => `₹${num(v)} lakh/MWh`} onChange={setVgf} />
        <Field id="mr" label="Merchant revenue" value={merchant} min={10} max={60} step={1} fmt={(v) => `₹${num(v)} lakh/MW-yr`} onChange={(v) => { touched.current = true; setMerchant(v) }} />
        <Field id="td" label="Tender tariff" value={tender} min={1.5} max={3} step={0.05} fmt={(v) => `₹${num(v, 2)} lakh/MW-mo`} onChange={setTender} />
        <Field id="sh" label="Contracted share" value={share} min={0} max={1} step={0.05} fmt={(v) => pct(v, 0)} onChange={setShare} />
        <Field id="dr" label="Discount rate" value={rate} min={0.06} max={0.16} step={0.005} fmt={(v) => pct(v)} onChange={setRate} />
        <span className={`stamp ${error ? 'err' : loading ? 'planning' : 'settled'}`} role="status">{error ? 'Error' : loading ? 'Re-pricing' : 'Priced'}</span>
      </div>
      {error && <p className="error">Couldn't price the project: {error}</p>}
      {data && (<>
        <Exhibit no="4.1" title="Returns for each way of earning from the same battery"
          source={<>PeakShift finance model. Merchant revenue defaults to the backtest's ₹/MW-year{backtestRev ? ` (${rsShort(backtestRev)})` : ''}, falling 3% a year. Tender tariffs: 2-hour BESS auctions cleared ₹1.8–2.4 lakh/MW/month in 2026. O&M 2% of capex a year.</>}
          notes={best && <>
            <p>At these inputs the <b>{best.label.toLowerCase()}</b> route has the highest NPV.</p>
            <p>Capex is the swing factor: blog quotes of ₹1.5–1.8 Cr/MWh are unverified, while recent tenders imply far lower costs. Slide it to see where each route stops paying.</p>
          </>}>
          <table className="stat">
            <thead><tr><th>Route</th><th>IRR</th><th>NPV</th><th>Payback</th><th>Year-1 net</th><th>Break-even capex</th></tr></thead>
            <tbody>
              {MIXES.map((m) => {
                const r = data.mixes[m.k]
                return (
                  <tr key={m.k} className={best?.k === m.k ? 'hl' : ''}>
                    <td>{m.label}{m.k === 'hybrid' ? ` (${pct(share, 0)} contracted)` : ''}<div className="note-inline">{m.foot}</div></td>
                    <td className={r.irr != null && r.irr > rate ? 'good' : 'bad'}>{r.irr == null ? 'n/a' : pct(r.irr)}</td>
                    <td className={r.npv > 0 ? 'good' : 'bad'}>{rsShort(r.npv)}</td>
                    <td>{r.payback_years == null ? 'never' : `${num(r.payback_years)} yr`}</td>
                    <td>{rsShort(r.year1_net)}</td>
                    <td>₹{num(r.breakeven_capex / 1e7, 2)} Cr/MWh</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Exhibit>
        <Exhibit no="4.2" title="What moves the hybrid NPV most: each input ±20%"
          source="PeakShift finance model; one input moved at a time, others held." full>
          <HBars diverging fmt={rsShort} rows={[...data.tornado].reverse().map((t) => ({ label: t.input, low: t.low, high: t.high }))} />
          <div className="legend" style={{ marginTop: 8 }}><span><i className="sw" style={{ background: 'var(--cap)' }} />Input −20%</span><span><i className="sw" style={{ background: 'var(--charge)' }} />Input +20%</span></div>
        </Exhibit>
      </>)}
    </>
  )
}
