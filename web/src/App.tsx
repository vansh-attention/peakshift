import { useEffect, useState } from 'react'
import { api } from './lib/api'
import { num } from './lib/format'
import { useAsync } from './lib/hooks'
import { Invest } from './screens/Invest'
import { Market } from './screens/Market'
import { Plan } from './screens/Plan'
import { Proof } from './screens/Proof'
import { Thinks } from './screens/Thinks'

const PAGES = [
  { id: 'market', label: 'The market', hint: 'why' },
  { id: 'plan', label: "Tomorrow's plan", hint: 'live' },
  { id: 'proof', label: 'The proof', hint: '977 days' },
  { id: 'thinks', label: 'How it thinks', hint: 'models' },
  { id: 'invest', label: 'Investment case', hint: 'IRR' },
]

function usePage() {
  const read = () => (PAGES.some((p) => `#${p.id}` === location.hash) ? location.hash.slice(1) : 'market')
  const [page, setPage] = useState(read)
  useEffect(() => {
    const on = () => setPage(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const go = (p: string) => { location.hash = p; scrollTo({ top: 0 }) }
  return [page, go] as const
}

export default function App() {
  const [page, go] = usePage()
  const { data: meta, error } = useAsync(() => api.meta(), [])
  const { data: proof } = useAsync(() => api.proof().catch(() => null), [])
  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        <div className="brand"><b>PeakShift</b><span>Battery dispatch · IEX</span></div>
        <div className="nav">
          {PAGES.map((p) => (
            <button key={p.id} aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}>
              {p.label}<small>{p.hint}</small>
            </button>
          ))}
        </div>
        {meta && (
          <div className="rail-foot">
            <strong>Real data</strong><br />IEX day-ahead market<br />{meta.data_start} → {meta.data_end}<br />{num(meta.n_days)} days × 96 blocks
          </div>
        )}
      </nav>
      <main className="page">
        {error && <p className="error">The PeakShift API isn't reachable ({error}). Start it with uvicorn on port 8000.</p>}
        {meta && page === 'market' && <Market meta={meta} go={go} />}
        {meta && page === 'plan' && <Plan meta={meta} />}
        {page === 'proof' && <Proof proof={proof} />}
        {page === 'thinks' && <Thinks proof={proof} />}
        {page === 'invest' && <Invest proof={proof} />}
      </main>
    </div>
  )
}
