import { Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { LazyGame } from './landing/GameSlot'
import { api } from './lib/api'
import { num } from './lib/format'
import { useAsync } from './lib/hooks'
import { Invest } from './screens/Invest'
import { Landing } from './screens/Landing'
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

/** Routes: empty or unknown hash → the landing story; #plan?d=YYYY-MM-DD etc. → the console; #play → the game alone. */
export type Route = { page: string; params: URLSearchParams }
function readRoute(): Route {
  const [name, query = ''] = location.hash.replace(/^#/, '').split('?')
  const known = name === 'play' || PAGES.some((p) => p.id === name)
  return { page: known ? name : 'home', params: new URLSearchParams(query) }
}

function useRoute() {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const on = () => setRoute(readRoute())
    addEventListener('hashchange', on)
    addEventListener('popstate', on)
    return () => { removeEventListener('hashchange', on); removeEventListener('popstate', on) }
  }, [])
  useLayoutEffect(() => { scrollTo(0, 0) }, [route.page])
  const go = (target: string) => {
    if (target === 'home') {
      history.pushState(null, '', location.pathname + location.search)
      setRoute(readRoute())
    } else {
      location.hash = target
    }
  }
  return [route, go] as const
}

export default function App() {
  const [route, go] = useRoute()
  const { data: meta, error } = useAsync(() => api.meta(), [])
  const { data: proof } = useAsync(() => api.proof().catch(() => null), [])
  const page = route.page

  useEffect(() => { history.scrollRestoration = 'manual' }, [])

  if (page === 'home') return <Landing meta={meta} proof={proof} go={go} />

  if (page === 'play') {
    return (
      <main className="play-solo">
        {LazyGame ? (
          <Suspense fallback={null}>
            <LazyGame initialDate={meta?.demo_day} onNavigate={(h) => go(h)} />
          </Suspense>
        ) : <p className="error">The game isn't built yet.</p>}
      </main>
    )
  }

  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        <button className="brand" onClick={() => go('home')} aria-label="PeakShift: back to the story">
          <b>PeakShift</b><span>Battery dispatch · IEX</span>
        </button>
        <div className="nav">
          {PAGES.map((p) => (
            <button key={p.id} aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}>
              {p.label}<small>{p.hint}</small>
            </button>
          ))}
        </div>
        {meta && (
          <div className="rail-foot">
            <strong>Real data</strong><br />IEX day-ahead market<br /><span>{meta.data_start}</span> → <span>{meta.data_end}</span><br />{num(meta.n_days)} days × 96 blocks
          </div>
        )}
      </nav>
      <main className="page">
        {error && <p className="error">The PeakShift API isn't reachable ({error}). Start it with start.bat.</p>}
        {meta && page === 'market' && <Market meta={meta} go={go} />}
        {meta && page === 'plan' && <Plan meta={meta} date={route.params.get('d') ?? undefined} />}
        {page === 'proof' && <Proof proof={proof} />}
        {page === 'thinks' && <Thinks proof={proof} />}
        {page === 'invest' && <Invest proof={proof} />}
      </main>
    </div>
  )
}
