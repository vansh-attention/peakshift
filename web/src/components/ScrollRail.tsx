import '../styles/scrollrail.css'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from 'react'
import { BEATS } from '../landing/story'
import { goToBeat } from '../landing/usePresenter'
import { getLenis, stageAnchor, useGlobalProgress } from '../lib/scroll'
import { Arrow } from './Tag'

/** The landing story's scrollbar. While it is mounted <html> carries .has-rail, which hides the native bar.
 *  A hairline track runs from under the top bar to the bottom; a 2px thumb, viewport / document long, follows the
 *  director's whole-page progress every scroll frame (a transform write, no layout read); one tick per presenter beat
 *  sits where goToBeat lands, the counter's beat drawn in ink. Geometry is measured on resize, on body / page resize and
 *  when the beat settles, never per frame.
 *  Pointer only: aria-hidden and outside the tab order, so PgDn/PgUp, arrows and the clicker stay with usePresenter.
 *  Hover a tick for its "06 / 16" tag and click it to go to that beat; drag the thumb, or press the track, to scroll
 *  immediately (no animated jump). Landing mirrors the top bar's dark-field tone onto the root (data-tone="dark"). */

const MIN_THUMB = 24
/** px either side of a tick that count as pointing at it */
const TICK_HIT = 7
/** px a press may travel and still count as a click on a tick */
const SLOP = 3

const pad = (n: number) => String(n).padStart(2, '0')
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

/** Where goToBeat(i) lands: a pinned beat's clean end state, a plain section's top (the presenter's rule). */
function beatLanding(i: number): number | null {
  const b = BEATS[i]
  if (b.stage && b.step) return stageAnchor(b.stage, b.step)
  const el = b.el ? document.getElementById(b.el) : null
  return el ? el.getBoundingClientRect().top + scrollY : null
}

/** Track top (viewport px), track and thumb length, scroll range, each beat's tick offset down the track, and the
 *  device pixel ratio the thumb snaps to. */
type Geo = { top: number; h: number; thumb: number; max: number; ticks: (number | null)[]; dpr: number }
type Press = { grab: number; y0: number; moved: boolean; tick: number | null }

const sameTicks = (a: (number | null)[], b: (number | null)[]) => a.length === b.length && a.every((v, i) => v === b[i])

/** Scroll to y now: Lenis when it runs (forced, so a running beat jump or the game's scroll lock cannot swallow it),
 *  the window under ?nolenis. */
function scrollNow(y: number) {
  const l = getLenis()
  if (l) l.scrollTo(y, { immediate: true, force: true })
  else window.scrollTo({ top: y, behavior: 'instant' })
}

export function ScrollRail({ ref, beat }: { ref?: Ref<HTMLDivElement>; beat: number }) {
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const geo = useRef<Geo>({ top: 0, h: 0, thumb: MIN_THUMB, max: 0, ticks: [], dpr: 1 })
  const press = useRef<Press | null>(null)
  const [ticks, setTicks] = useState<(number | null)[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)

  /** Per scroll frame: one transform write from cached geometry, snapped to device pixels so the thumb stays crisp. */
  const paint = useCallback((gp: number) => {
    const g = geo.current
    const y = Math.round(gp * (g.h - g.thumb) * g.dpr) / g.dpr
    thumb.current?.style.setProperty('transform', `translate3d(0, ${y}px, 0)`)
  }, [])

  const measure = useCallback(() => {
    const t = track.current
    if (!t) return
    const r = t.getBoundingClientRect()
    const docH = document.documentElement.scrollHeight
    const max = Math.max(0, docH - innerHeight)
    const th = max > 0 ? Math.min(r.height, Math.max(MIN_THUMB, Math.round((r.height * innerHeight) / docH))) : r.height
    const dpr = devicePixelRatio || 1
    const next = BEATS.map((_, i) => {
      const y = beatLanding(i)
      return y == null || max <= 0 ? null : Math.round((th / 2 + clamp(y / max) * (r.height - th)) * dpr) / dpr
    })
    geo.current = { top: r.top, h: r.height, thumb: th, max, ticks: next, dpr }
    thumb.current?.style.setProperty('height', `${th}px`)
    paint(max > 0 ? clamp(scrollY / max) : 0)
    setTicks((prev) => (sameTicks(prev, next) ? prev : next))
  }, [paint])

  // Hide the native bar before the first paint, so the board is never laid out twice.
  useLayoutEffect(() => {
    const html = document.documentElement
    html.classList.add('has-rail')
    return () => html.classList.remove('has-rail', 'rail-drag')
  }, [])

  useEffect(() => {
    measure()
    const ro = new ResizeObserver(() => measure())
    ro.observe(document.body)
    // under ?nolenis the body stays viewport-tall; the landing root still sizes to its content
    const lp = track.current?.closest('.lp')
    if (lp) ro.observe(lp)
    addEventListener('resize', measure)
    return () => { ro.disconnect(); removeEventListener('resize', measure) }
  }, [measure])
  // Data arriving can move section tops without resizing anything; a settled beat is a cheap moment to re-check.
  useEffect(() => { measure() }, [measure, beat])

  useGlobalProgress(paint)

  const tickAt = (clientY: number): number | null => {
    const g = geo.current
    const y = clientY - g.top
    let best: number | null = null
    let bd = TICK_HIT + 1
    g.ticks.forEach((t, i) => {
      if (t == null) return
      const d = Math.abs(t - y)
      if (d < bd) { bd = d; best = i }
    })
    return best
  }

  const scrollFor = (clientY: number, grab: number) => {
    const g = geo.current
    scrollNow(Math.round(clamp((clientY - g.top - grab) / Math.max(1, g.h - g.thumb)) * g.max))
  }

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const g = geo.current
    if (g.max <= 0 || !track.current) return
    g.top = track.current.getBoundingClientRect().top
    const y = e.clientY - g.top
    const thumbTop = clamp(scrollY / g.max) * (g.h - g.thumb)
    const onThumb = y >= thumbTop - 2 && y <= thumbTop + g.thumb + 2
    const tick = tickAt(e.clientY)
    e.currentTarget.setPointerCapture(e.pointerId)
    // On the thumb: keep the grab point. Elsewhere: the thumb centres on the pointer. A bare track press jumps at once;
    // a press on a tick waits, because releasing it without moving goes to that beat instead.
    const p: Press = { grab: onThumb ? y - thumbTop : g.thumb / 2, y0: e.clientY, moved: false, tick }
    if (!onThumb && tick == null) { p.moved = true; scrollFor(e.clientY, p.grab) }
    press.current = p
    document.documentElement.classList.add('rail-drag')
    setDragging(true)
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current
    if (!p) { setHover(tickAt(e.clientY)); return }
    if (!p.moved && Math.abs(e.clientY - p.y0) < SLOP) return
    p.moved = true
    scrollFor(e.clientY, p.grab)
  }

  const end = (commit: boolean) => {
    const p = press.current
    if (!p) return
    press.current = null
    document.documentElement.classList.remove('rail-drag')
    setDragging(false)
    if (commit && !p.moved && p.tick != null) goToBeat(p.tick)
  }

  const tagY = hover != null && !dragging ? ticks[hover] : null
  return (
    <div ref={ref} className="rail" aria-hidden data-drag={dragging || undefined}>
      <div
        className="rail-hit"
        data-tick={(hover != null && !dragging) || undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        onLostPointerCapture={() => end(false)}
        onPointerLeave={() => setHover(null)}
        onMouseDown={(e) => e.preventDefault()}
      >
        <div ref={track} className="rail-track" />
        {ticks.map((y, i) => y == null ? null : (
          <i key={BEATS[i].key} className="rail-tick" style={{ top: y }}
            data-on={i === beat || undefined} data-hover={(i === hover && !dragging) || undefined} />
        ))}
        <span ref={thumb} className="rail-thumb" />
      </div>
      {hover != null && tagY != null && (
        <span className="tag rail-tag" style={{ top: tagY }}>
          <span className="rail-n">{pad(hover + 1)} / {pad(BEATS.length)}</span>
          <span className="rail-k">{BEATS[hover].key}</span>
          <Arrow dir="right" />
        </span>
      )}
    </div>
  )
}
