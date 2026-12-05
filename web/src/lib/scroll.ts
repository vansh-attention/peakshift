import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type Lenis from 'lenis'
import { useLenis } from 'lenis/react'

/** Scroll director for the landing story.
 *  Lenis smooths the wheel; CSS `position: sticky` pins each stage; this module runs on every scroll frame and writes
 *  the stage state straight onto the DOM, so React never re-renders per frame:
 *    data-step="b3"            current step of the stage (claims and cell states fire on it as CSS transitions)
 *    data-seen="a b1 b2 b3"    every step reached so far (`[data-seen~="b2"]` = "b2 or later")
 *    (descendants with data-k="b5 b6" show while the step is listed: CSS `[data-step="b5"] [data-k~="b5"]`)
 *    --sp / --p               progress through the current step / through the whole stage (0..1, scrubbed)
 *  Scroll only scrubs data-carrying things (curve draw, playhead, battery, cumulative lines). */

export type StepDef = readonly [name: string, weight: number]
export type StageState = { p: number; step: number; name: string; sp: number }
type Stage = {
  outer: HTMLElement; pin: HTMLElement; steps: readonly StepDef[]; cum: number[]; total: number
  top: number; span: number; step: number; sp: number; p: number
}

const stages = new Map<string, Stage>()
const subs = new Map<string, Set<(s: StageState) => void>>()
const globalSubs = new Set<(progress: number) => void>()
let lenis: Lenis | null = null

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const getLenis = () => lenis
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

function measure() {
  for (const s of stages.values()) {
    s.top = s.outer.getBoundingClientRect().top + scrollY
    s.span = Math.max(1, s.outer.offsetHeight - innerHeight)
  }
}

function stateOf(s: Stage): StageState {
  return { p: s.p, step: s.step, name: s.steps[s.step][0], sp: s.sp }
}

function update() {
  const y = scrollY
  const reduced = reducedMotion()
  for (const [id, s] of stages) {
    const p = clamp((y - s.top) / s.span)
    const t = p * s.total
    let i = 0
    while (i < s.steps.length - 1 && t >= s.cum[i + 1]) i++
    const sp = reduced ? 1 : clamp((t - s.cum[i]) / s.steps[i][1])
    let changed = false
    if (i !== s.step) {
      s.step = i
      const name = s.steps[i][0]
      s.pin.dataset.step = name
      s.pin.dataset.seen = s.steps.slice(0, i + 1).map((x) => x[0]).join(' ')
      changed = true
    }
    if (changed || Math.abs(sp - s.sp) > 1e-4 || Math.abs(p - s.p) > 1e-4) {
      s.sp = sp
      s.p = p
      s.pin.style.setProperty('--sp', sp.toFixed(4))
      s.pin.style.setProperty('--p', p.toFixed(4))
      const st = stateOf(s)
      subs.get(id)?.forEach((f) => f(st))
    }
  }
  const max = document.documentElement.scrollHeight - innerHeight
  const gp = max > 0 ? clamp(y / max) : 0
  globalSubs.forEach((f) => f(gp))
}

/** Mount once inside the landing (inside <ReactLenis root> when Lenis is on). */
export function ScrollDirector() {
  const instance = useLenis((l) => {
    update()
    document.documentElement.style.setProperty('--vel', clamp(l.velocity, -60, 60).toFixed(2))
  })
  useEffect(() => {
    lenis = instance ?? null
    return () => { lenis = null }
  }, [instance])
  useEffect(() => {
    const onScroll = () => update()
    const onResize = () => { measure(); update() }
    measure(); update()
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onResize)
    const ro = new ResizeObserver(onResize)
    ro.observe(document.body)
    return () => {
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onResize)
      ro.disconnect()
      document.documentElement.style.removeProperty('--vel')
    }
  }, [])
  return null
}

/** A pinned stage: put `outer` on the tall section and `pin` on its sticky child; `height` goes on the section. */
export function useStage(id: string, steps: readonly StepDef[]) {
  const outer = useRef<HTMLElement>(null)
  const pin = useRef<HTMLDivElement>(null)
  const total = steps.reduce((a, s) => a + s[1], 0)
  useLayoutEffect(() => {
    const o = outer.current, p = pin.current
    if (!o || !p) return
    const cum = [0]
    steps.forEach((s) => cum.push(cum[cum.length - 1] + s[1]))
    stages.set(id, { outer: o, pin: p, steps, cum, total: cum[cum.length - 1], top: 0, span: 1, step: -1, sp: -1, p: -1 })
    measure(); update()
    return () => { stages.delete(id) }
  }, [id, steps])
  return { outer, pin, height: `calc(${total} * 100svh + 100svh)` }
}

function addSub(id: string, f: (s: StageState) => void) {
  if (!subs.has(id)) subs.set(id, new Set())
  subs.get(id)!.add(f)
  const s = stages.get(id)
  if (s && s.step >= 0) f(stateOf(s))
  return () => { subs.get(id)?.delete(f) }
}

/** Direct-to-DOM subscription (no React render): for per-frame scrubs like the battery fill. */
export function useStageEffect(id: string, f: (s: StageState) => void) {
  const ref = useRef(f)
  useLayoutEffect(() => { ref.current = f })
  useEffect(() => addSub(id, (s) => ref.current(s)), [id])
}

/** React state derived from a stage; only re-renders when the selected value changes (keep it coarse). */
export function useStageValue<T>(id: string, select: (s: StageState) => T, initial: T): T {
  const [v, setV] = useState<T>(initial)
  const ref = useRef(select)
  useLayoutEffect(() => { ref.current = select })
  useEffect(() => addSub(id, (s) => setV(ref.current(s))), [id])
  return v
}

/** Whole-page progress 0..1 (top-bar strip). Direct-to-DOM. */
export function useGlobalProgress(f: (p: number) => void) {
  const ref = useRef(f)
  useLayoutEffect(() => { ref.current = f })
  useEffect(() => {
    const g = (p: number) => ref.current(p)
    globalSubs.add(g)
    return () => { globalSubs.delete(g) }
  }, [])
}

/** Scroll position that shows `step` of stage `id` at sub-progress `at` (scrubs finish by 0.85, so 0.9 is a clean end state). */
export function stageAnchor(id: string, step: string, at = 0.9): number | null {
  const s = stages.get(id)
  if (!s) return null
  measure()
  const i = s.steps.findIndex((x) => x[0] === step)
  if (i < 0) return null
  return s.top + s.span * ((s.cum[i] + s.steps[i][1] * at) / s.total)
}

export function scrollToY(y: number, opts: { duration?: number; immediate?: boolean } = {}) {
  const immediate = opts.immediate || reducedMotion()
  if (lenis) {
    lenis.scrollTo(y, { duration: opts.duration ?? 1.1, immediate, lock: true, force: true })
  } else {
    scrollTo({ top: y, behavior: immediate ? 'auto' : 'smooth' })
  }
}

export function scrollToEl(el: Element | null, opts: { offset?: number; duration?: number } = {}) {
  if (!el) return
  scrollToY(el.getBoundingClientRect().top + scrollY + (opts.offset ?? 0), opts)
}

/** For the game board: stop smooth scrolling while the visitor paints, so drags never scroll the page. */
export function setScrollLock(active: boolean) {
  if (!lenis) return
  if (active) lenis.stop()
  else lenis.start()
}

/** Sets data-in on an element once it is 25% into the viewport (non-pinned sections). */
export function useInView<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.toggleAttribute('data-in', true) }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return ref
}
