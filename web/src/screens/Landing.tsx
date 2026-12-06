import 'lenis/dist/lenis.css'
import '../landing/landing.css'
import { ReactLenis } from 'lenis/react'
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { Wordmark } from '../components/Brand'
import { ScrollRail } from '../components/ScrollRail'
import { DayStage } from '../landing/DayStage'
import { GameSlot } from '../landing/GameSlot'
import { HowTrack } from '../landing/HowTrack'
import { Business, Cta, ProofStage } from '../landing/ProofStage'
import { BEATS, GAME_DAY_FALLBACK } from '../landing/story'
import { goToBeat, usePresenter } from '../landing/usePresenter'
import { useStoryData } from '../landing/useStoryData'
import type { Meta, Proof } from '../lib/api'
import { ScrollDirector, scrollToEl, scrollToY, setScrollLock, stageAnchor, useGlobalProgress } from '../lib/scroll'

/** ?nolenis falls back to native scrolling (the director still runs). */
const NO_LENIS = new URLSearchParams(location.search).has('nolenis')

/** Beats painted on the dark field; the top bar goes transparent with ground-coloured ink over them. */
const DARK_KEYS = new Set(['hero', 'cta'])

/** Where the dark beats start and end, in whole-page progress (the 0..1 the director hands useGlobalProgress), so each
 *  scroll frame is a comparison, not a layout read. Same boundaries as the beat counter (a pinned beat ends where the
 *  next beat's step begins; a plain section begins at its top), but without the counter's settle delay, so the bar
 *  turns on the same frame as the field behind it. Re-measured when the page reflows. */
type Span = [from: number, to: number]
function measureDark(barH: number): Span[] {
  const max = document.documentElement.scrollHeight - innerHeight
  if (max <= 0) return [[-1, 2]]
  const top = (i: number): number | null => {
    const b = BEATS[i]
    if (!b) return null
    if (b.stage && b.step) return stageAnchor(b.stage, b.step, 0)
    const el = b.el ? document.getElementById(b.el) : null
    return el ? el.getBoundingClientRect().top + scrollY : null
  }
  const spans: Span[] = []
  BEATS.forEach((b, i) => {
    if (!DARK_KEYS.has(b.key)) return
    const start = i === 0 ? 0 : top(i)
    const end = i === BEATS.length - 1 ? Infinity : top(i + 1)
    if (start == null || end == null) return
    // A plain section turns the bar once its field reaches the bar's middle; pinned steps turn with the step itself.
    const lead = b.el ? barH / 2 : 0
    spans.push([(start - lead) / max, end === Infinity ? 2 : (end - lead) / max])
  })
  return spans
}

type Tone = { spans: Span[]; gp: number; dark: boolean | null }

/** `mirror` (the scroll rail) takes the same attribute in the same write, so both turn on one frame. */
function paintTone(el: HTMLElement | null, t: Tone, mirror?: HTMLElement | null) {
  if (!el) return
  const d = t.spans.some(([a, b]) => t.gp >= a && t.gp < b)
  if (d === t.dark) return
  t.dark = d
  for (const e of [el, mirror]) {
    if (!e) continue
    if (d) e.setAttribute('data-tone', 'dark')
    else e.removeAttribute('data-tone')
  }
}

function remeasureTone(el: HTMLElement | null, t: Tone, mirror?: HTMLElement | null) {
  t.spans = measureDark(el?.offsetHeight ?? 0)
  paintTone(el, t, mirror)
}

/** Writes data-tone="dark" on the bar (and the rail) while a dark beat is under it, and --gp (page progress) for the
 *  progress line. */
function useBarState(bar: RefObject<HTMLElement | null>, beat: number, rail: RefObject<HTMLElement | null>) {
  const tone = useRef<Tone>({ spans: [[-1, 0.0001]], gp: 0, dark: null })
  // The story opens on the hero: start dark before the first paint, then measure for real.
  useLayoutEffect(() => { paintTone(bar.current, tone.current, rail.current) }, [bar, rail])
  useEffect(() => {
    const t = tone.current
    remeasureTone(bar.current, t, rail.current)
    const ro = new ResizeObserver(() => remeasureTone(bar.current, t, rail.current))
    ro.observe(document.body)
    return () => ro.disconnect()
  }, [bar, rail])
  // Data arriving can move section tops without resizing the body; a settled beat is a cheap moment to re-check.
  useEffect(() => { remeasureTone(bar.current, tone.current, rail.current) }, [bar, rail, beat])
  useGlobalProgress((p) => {
    tone.current.gp = p
    paintTone(bar.current, tone.current, rail.current)
    bar.current?.style.setProperty('--gp', p.toFixed(4))
  })
}

function TopBar({ beat, total, offline, go, rail }: {
  beat: number; total: number; offline: boolean; go: (p: string) => void; rail: RefObject<HTMLDivElement | null>
}) {
  const bar = useRef<HTMLElement>(null)
  useBarState(bar, beat, rail)
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <header ref={bar} className="lp-top" data-hero={beat === 0 ? "" : undefined}>
      <div className="lp-top-in">
        <Wordmark className="lp-brand" onClick={() => scrollToY(0, { duration: 1.4 })} label="PeakShift: back to the start" />
        {offline && <span className="tag coral lp-offline" role="status">Data offline</span>}
        <span className="lp-progress" aria-hidden><i /></span>
        <button type="button" className="lp-count" onClick={() => goToBeat(beat + 1)} aria-label={`Beat ${beat + 1} of ${total}: next`}>
          {pad(beat + 1)} / {pad(total)}
        </button>
        <button type="button" className="btn ghost lp-top-btn" onClick={() => go('plan')}>Open the console</button>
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
  const rail = useRef<HTMLDivElement>(null)
  // The rail renders before the bar so its ref is attached when the bar's layout effect paints the opening tone.
  const page = (
    <div className="lp">
      <ScrollDirector />
      <ScrollRail ref={rail} beat={beat} />
      <TopBar beat={beat} total={total} offline={offline} go={go} rail={rail} />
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
