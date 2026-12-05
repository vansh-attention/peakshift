import 'lenis/dist/lenis.css'
import '../landing/landing.css'
import { ReactLenis } from 'lenis/react'
import { useRef, type CSSProperties } from 'react'
import { GridNumber } from '../components/GridNumber'
import { DayStage } from '../landing/DayStage'
import { GameSlot } from '../landing/GameSlot'
import { HowTrack } from '../landing/HowTrack'
import { Business, Cta, ProofStage } from '../landing/ProofStage'
import { GAME_DAY_FALLBACK } from '../landing/story'
import { goToBeat, usePresenter } from '../landing/usePresenter'
import { useStoryData } from '../landing/useStoryData'
import type { Meta, Proof } from '../lib/api'
import { ScrollDirector, scrollToEl, scrollToY, setScrollLock, useGlobalProgress } from '../lib/scroll'

/** ?nolenis falls back to native scrolling (the director still runs). */
const NO_LENIS = new URLSearchParams(location.search).has('nolenis')

function TopBar({ beat, total, offline, go }: { beat: number; total: number; offline: boolean; go: (p: string) => void }) {
  const strip = useRef<HTMLDivElement>(null)
  useGlobalProgress((p) => strip.current?.style.setProperty('--gp', p.toFixed(4)))
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <header className="lp-top">
      <div className="lp-top-in">
        <button className="lp-brand" onClick={() => scrollToY(0, { duration: 1.4 })} aria-label="PeakShift: back to the start">
          <b>PeakShift</b><i className="lp-slash" aria-hidden />
        </button>
        <div ref={strip} className="lp-strip24" aria-hidden>
          {Array.from({ length: 24 }, (_, i) => <i key={i} style={{ ['--k' as string]: i } as CSSProperties} />)}
        </div>
        {offline && <span className="stamp err" role="status">Data offline</span>}
        <button className="lp-count" onClick={() => goToBeat(beat + 1)} aria-label={`Beat ${beat + 1} of ${total}: next`}>
          <GridNumber value={`${pad(beat + 1)}/${total}`} cell={3} tone="ink" animate={false} label={`Beat ${beat + 1} of ${total}`} />
        </button>
        <button className="lp-top-btn" onClick={() => go('plan')}>Open the console</button>
      </div>
    </header>
  )
}

export function Landing({ meta, proof, go }: { meta: Meta | null; proof: Proof | null; go: (page: string) => void }) {
  const { story, market, fin, offline } = useStoryData(meta, proof)
  const { beat, total } = usePresenter(go)
  const sinceYear = meta?.data_start ? meta.data_start.slice(0, 4) : null
  const longRun = (proof?.strategies?.scenario?.capture as number | undefined) ?? null
  const nDays = (proof?.meta?.n_days as number | undefined) ?? null
  const gameDay = meta?.demo_day ?? GAME_DAY_FALLBACK
  const page = (
    <div className="lp">
      <ScrollDirector />
      <TopBar beat={beat} total={total} offline={offline} go={go} />
      <main>
        <DayStage story={story} capShare={market?.share_at_cap ?? null} sinceYear={sinceYear} longRun={longRun} nDays={nDays}
          go={go} onPlay={() => scrollToEl(document.getElementById('beat'), { duration: 1.8 })} />
        <HowTrack story={story} proof={proof} />
        <section id="beat" className="lp-gamesec">
          <GameSlot date={gameDay} go={go} onInteract={setScrollLock} />
        </section>
        <ProofStage proof={proof} story={story} />
        <Business fin={fin} meta={meta} nDays={nDays} />
        <Cta go={go} meta={meta} nDays={nDays} />
      </main>
    </div>
  )
  if (NO_LENIS) return page
  return (
    <ReactLenis root options={{ lerp: 0.1, smoothWheel: true, anchors: false, autoRaf: true, respectReducedMotion: true }}>
      {page}
    </ReactLenis>
  )
}
