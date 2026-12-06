import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GridNumber } from '../components/GridNumber'
import { EPS, maxAbsDiff, simulateIntent, type Clip, type SimOut } from '../lib/sim'
import { clockIST, daysBetween, dayMonth, dayMonthYear, isoShift, mwh2, pct1, rsSigned, shortDay, todayIST, weekday, weekdayShort } from './fmt'
import { ApiError, fetchGame, loadLock, postLock, postSimulate, saveLock, type ApiErrorKind, type GameDay, type LockResult, type SimResult, type StoredLock } from './gameApi'
import { DatePicker } from './DatePicker'
import { GameGrid, HourLabels, SocStrip, type CellView } from './GameGrid'
import { Results } from './Results'
import { standingLine, verdict } from './verdict'
import { SocMeter } from './SocMeter'
import { useReducedMotion, useRunClock } from './useRunClock'
import './game.css'

/** Named days (all real): the demo Sunday when the peak moved, a summer weekday, and the textbook winter weekday. */
const DEMO_DAY = '2026-11-29'
const SUMMER_DAY = '2026-06-11'
const WINTER_DAY = '2026-12-02'
const BLOCKS = 96
const RUN_MS = 7000          // the race: 96 blocks in 7 s (~73 ms per block)
const SEAL_MS = 300          // seal-opening flash
const SETTLING_AFTER_MS = 150
const PRESET_MS = 600        // left-to-right preset fill

/** 'locked': a day IEX has not cleared, both plans sealed (nothing to score until its prices arrive). */
type Phase = 'paint' | 'settling' | 'opening' | 'running' | 'done' | 'locked'
/** 'next': the first day IEX has not cleared; 'pick': any day from the calendar (or a random one). */
type ChipId = 'last' | 'summer' | 'winter' | 'next' | 'pick'
type Tool = 1 | -1 | 0

const CLIP_REASON: Record<Exclude<Clip, ''>, string> = { full: 'Battery full', empty: 'Battery empty', cycle: 'Daily cycle used' }
const EMPTY = () => new Array<number>(BLOCKS).fill(0)
const sameIntent = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i])
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** One sentence for a failed run or lock, with the start.bat hint when nothing answered. */
function runErrText(e: unknown, locking = false): string {
  const what = locking ? "The plan didn't lock" : "The run didn't settle"
  if (e instanceof ApiError && e.kind === 'offline' && e.status === 0) {
    return `${what}: the PeakShift API isn't reachable. Start it with start.bat, then press R.`
  }
  if (e instanceof ApiError && e.kind === 'outdated') return `${e.message} Then press R.`
  return `${what}: ${errText(e).replace(/[.\s]+$/, '')}. Press R to try again.`
}
/** Has IEX published an open day's prices yet (about 1 pm IST the day before), and when that is in words. */
function clearsInfo(clearsAt: string | null | undefined, yIso: string): { future: boolean; when: string } {
  const at = clearsAt ? Date.parse(clearsAt) : NaN
  return { future: !Number.isFinite(at) || Date.now() < at, when: yIso === todayIST() ? 'today' : `on ${weekday(yIso)}` }
}

/** Dev-only URL flags for screenshots and checks, read from the hash query (#play?auto=1&d=2026-12-02):
 *  d=YYYY-MM-DD opens that day; auto=paint paints the D preset; auto=1 paints it and runs a 0-second race. */
type DevFlags = { auto: 'run' | 'paint' | null; date: string | null }
function readDevFlags(): DevFlags {
  if (!import.meta.env.DEV || typeof location === 'undefined') return { auto: null, date: null }
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
  const a = q.get('auto')
  const d = q.get('d')
  return { auto: a === '1' ? 'run' : a === 'paint' ? 'paint' : null, date: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null }
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function Game(props: { initialDate?: string; onNavigate?: (hash: string) => void; onInteract?: (active: boolean) => void }) {
  const { initialDate, onNavigate, onInteract } = props
  const lastDay = initialDate ?? DEMO_DAY
  const [dev] = useState(readDevFlags)
  const reducedPref = useReducedMotion()
  const reduced = reducedPref || dev.auto === 'run'

  // ---- day selection + data
  const [chip, setChip] = useState<ChipId>(() =>
    dev.date == null || dev.date === lastDay ? 'last' : dev.date === SUMMER_DAY ? 'summer' : dev.date === WINTER_DAY ? 'winter' : 'pick')
  const [picked, setPicked] = useState<string | null>(dev.date)
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickBtn = useRef<HTMLButtonElement>(null)
  const date = chip === 'last' ? lastDay : chip === 'summer' ? SUMMER_DAY : chip === 'winter' ? WINTER_DAY : (picked ?? lastDay)
  const [day, setDay] = useState<GameDay | null>(null)
  const [loadErr, setLoadErr] = useState<{ date: string; msg: string; kind: ApiErrorKind } | null>(null)
  const [reload, setReload] = useState(0)
  const loading = day?.date !== date && !(loadErr && loadErr.date === date)
  // `day` can still hold the previous day while the next one loads or after its load failed:
  // nothing that runs or reads the selected day may use it until its date matches.
  const ready = !!day && day.date === date
  useEffect(() => {
    const ctl = new AbortController()
    fetchGame(date, ctl.signal)
      .then((d) => { setDay(d); setLoadErr(null) })
      .catch((e) => {
        if (ctl.signal.aborted) return
        setLoadErr({ date, msg: errText(e), kind: e instanceof ApiError ? e.kind : 'offline' })
      })
    return () => ctl.abort()
  }, [date, reload])

  // ---- painting
  const [intent, setIntent] = useState<number[]>(EMPTY)
  const [tool, setTool] = useState<Tool>(1)
  const [hover, setHover] = useState<number | null>(null)
  const strokeVal = useRef<number>(1)
  const presetAnim = useRef<{ raf: number; target: number[] } | null>(null)

  // ---- run
  const [phase, setPhase] = useState<Phase>('paint')
  const [sim, setSim] = useState<SimResult | null>(null)
  const [k, setK] = useState(-1)
  const [runKey, setRunKey] = useState(0)
  const [slow, setSlow] = useState(false)
  const [runErr, setRunErr] = useState<string | null>(null)
  const [nudge, setNudge] = useState(false)
  const runCtl = useRef<AbortController | null>(null)
  // An open day's sealed plans, and a plan locked earlier in this browser that was loaded back in.
  const [lock, setLock] = useState<LockResult | null>(null)
  const [restored, setRestored] = useState<(StoredLock & { date: string }) | null>(null)

  const preview: SimOut | null = useMemo(() => (day ? simulateIntent(intent, day.battery) : null), [intent, day])
  const painted = intent.some((v) => v !== 0)
  const busy = phase === 'settling' || phase === 'opening' || phase === 'running'

  const stopPreset = useCallback((finish: boolean) => {
    const a = presetAnim.current
    if (!a) return
    cancelAnimationFrame(a.raf)
    presetAnim.current = null
    if (finish) setIntent(a.target.slice())
  }, [])

  const toPaint = useCallback(() => {
    runCtl.current?.abort()
    setPhase('paint'); setSim(null); setLock(null); setK(-1); setSlow(false); setRunErr(null)
  }, [])

  useEffect(() => () => { runCtl.current?.abort(); if (presetAnim.current) cancelAnimationFrame(presetAnim.current.raf) }, [])

  const stroke = useCallback((b: number, first: boolean) => {
    if (busy) return
    if (phase === 'done') toPaint()
    if (first) {
      stopPreset(true)
      setNudge(false)
      strokeVal.current = tool !== 0 && intent[b] === tool ? 0 : tool
    }
    const v = strokeVal.current
    setIntent((prev) => {
      if (prev[b] === v) return prev
      const next = prev.slice()
      next[b] = v
      return next
    })
  }, [busy, phase, tool, intent, toPaint, stopPreset])

  const applyPreset = useCallback((target: number[] | undefined) => {
    if (!target || target.length !== BLOCKS || busy) return
    stopPreset(false)
    if (phase === 'done') toPaint()
    setNudge(false)
    if (reduced) { setIntent(target.slice()); return }
    const from = intent.slice()
    const t0 = performance.now()
    let cols = -1
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / PRESET_MS)
      const c = Math.ceil(p * 24)
      if (c !== cols) {
        cols = c
        setIntent(from.map((v, b) => (Math.floor(b / 4) < c ? target[b] : v)))
      }
      if (p < 1 && presetAnim.current) presetAnim.current.raf = requestAnimationFrame(step)
      else presetAnim.current = null
    }
    presetAnim.current = { raf: requestAnimationFrame(step), target }
  }, [busy, phase, reduced, intent, stopPreset, toPaint])

  const clear = useCallback(() => {
    if (busy) return
    stopPreset(false)
    if (phase === 'done') toPaint()
    setIntent(EMPTY())
  }, [busy, phase, stopPreset, toPaint])

  // ---- run the day
  const run = useCallback(async (override?: number[]) => {
    if (!day || day.date !== date || busy) return
    // A preset may still be sweeping in (D then R in quick succession): send its target, not the half-drawn frame.
    const pending = presetAnim.current?.target
    const sent = override ?? pending ?? intent
    if (!sent.some((v) => v !== 0)) { setNudge(true); return }
    stopPreset(true)
    runCtl.current?.abort()
    const ctl = new AbortController()
    runCtl.current = ctl
    setRunErr(null); setPhase('settling'); setSlow(false)
    const t = setTimeout(() => setSlow(true), SETTLING_AFTER_MS)
    const local = simulateIntent(sent, day.battery)
    const open = day.settled === false
    try {
      if (open) {
        // Nobody knows this day's prices yet: seal both plans now; R races them once IEX clears the day.
        const res = await postLock(day.date, sent, ctl.signal)
        if (ctl.signal.aborted) return
        saveLock(day.date, sent)
        setLock(res)
        setPhase(reduced ? 'locked' : 'opening')
        return
      }
      const res = await postSimulate(day.date, sent, ctl.signal)
      if (ctl.signal.aborted) return
      if (import.meta.env.DEV) {
        const y = res.plans.you
        const diffs = (['charge', 'discharge', 'soc'] as const).map((key) => [key, maxAbsDiff(local[key], y[key])] as const).filter(([, d]) => d > 1e-6)
        const clipDiff = local.clipped.findIndex((c, i) => c !== (y.clipped?.[i] ?? ''))
        if (diffs.length || clipDiff >= 0) console.error('[game] sim.ts preview differs from server plans.you', { diffs, firstClipMismatch: clipDiff })
      }
      setSim(res)
      setK(-1)
      if (reduced) { setK(BLOCKS - 1); setPhase('done') } else setPhase('opening')
    } catch (e) {
      if (ctl.signal.aborted) return
      setRunErr(runErrText(e, open))
      setPhase('paint')
    } finally {
      clearTimeout(t)
      setSlow(false)
    }
  }, [day, date, busy, intent, reduced, stopPreset])

  // Dev-only auto mode (#play?auto=1 or auto=paint): paint the D preset once the day loads, then run instantly.
  const autoDone = useRef(false)
  useEffect(() => {
    if (!dev.auto || autoDone.current || !day || loading || phase !== 'paint') return
    autoDone.current = true
    const target = day.presets.copy_yesterday.slice()
    setIntent(target)
    if (dev.auto === 'run') void run(target)
  }, [dev.auto, day, loading, phase, run])

  useEffect(() => {
    if (phase !== 'opening') return
    const toLocked = !!lock && lock.date === date
    const t = setTimeout(() => {
      if (toLocked) setPhase('locked')
      else { setRunKey((n) => n + 1); setPhase('running') }
    }, SEAL_MS)
    return () => clearTimeout(t)
  }, [phase, lock, date])

  // A plan locked earlier in this browser comes back when its day is opened again: on a day that has
  // cleared since, R now races it on the real prices; on a still-open day, R seals it again.
  useEffect(() => {
    if (!ready || !day || phase !== 'paint' || restored?.date === day.date || intent.some((v) => v !== 0)) return
    const saved = loadLock(day.date)
    if (!saved) return
    // Syncing from localStorage (an outside store) once per day, guarded by `restored`: no render loop.
    // eslint-disable-next-line react/set-state-in-effect
    setIntent(saved.intent.slice())
    setRestored({ ...saved, date: day.date })
  }, [ready, day, phase, intent, restored])

  useRunClock({
    running: phase === 'running',
    runKey,
    durationMs: reduced ? 0 : RUN_MS,
    blocks: BLOCKS,
    onFrame: setK,
    onDone: () => setPhase('done'),
  })

  const skip = useCallback(() => { if (phase === 'running' || phase === 'opening') { setK(BLOCKS - 1); setPhase('done') } }, [phase])
  const replay = useCallback(() => {
    if (!sim) return
    setK(-1)
    if (reduced) { setK(BLOCKS - 1); setPhase('done'); return }
    setRunKey((n) => n + 1)
    setPhase('running')
  }, [sim, reduced])

  // ---- day chips
  const range = day?.range ?? null
  const nextDay = range?.open?.[0] ?? null
  const pickChip = useCallback((c: ChipId) => {
    if (c === 'next') {
      if (!nextDay) return
      setPicked(nextDay)
    }
    if (c === 'pick' && !picked) return
    setChip(c)
    setPickerOpen(false)
    toPaint()
    setHover(null)
  }, [nextDay, picked, toPaint])
  /** Any date: a named day lights its own chip, the first open day lights "Tomorrow". */
  const pickDate = useCallback((iso: string) => {
    setPicked(iso)
    setChip(iso === lastDay ? 'last' : iso === SUMMER_DAY ? 'summer' : iso === WINTER_DAY ? 'winter' : iso === nextDay ? 'next' : 'pick')
    setPickerOpen(false)
    toPaint()
    setHover(null)
  }, [lastDay, nextDay, toPaint])
  /** A random cleared day (never an open one: there is nothing to race on it yet). */
  const pickRandom = useCallback(() => {
    if (!range) return
    const n = daysBetween(range.start, range.end)
    pickDate(isoShift(range.start, Math.floor(Math.random() * (n + 1))))
  }, [range, pickDate])
  const closePicker = useCallback((refocus: boolean) => {
    setPickerOpen(false)
    if (refocus) pickBtn.current?.focus()
  }, [])
  const another = useCallback(() => {
    const order: ChipId[] = ['last', 'summer', 'winter']
    pickChip(order[(order.indexOf(chip) + 1) % order.length])
  }, [chip, pickChip])
  const toPlan = useCallback(() => {
    const h = `plan?d=${day?.date ?? date}`
    if (onNavigate) onNavigate(h)
    else location.hash = h
  }, [onNavigate, day, date])

  // ---- global keys: only while the section is at least 40% visible, no modifiers, not typing
  const root = useRef<HTMLElement>(null)
  const visible = useRef(false)
  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver !== 'function') { visible.current = true; return }
    const io = new IntersectionObserver(([e]) => { visible.current = e.intersectionRatio >= 0.4 }, { threshold: [0, 0.2, 0.4, 0.6, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const keyMap = useRef<Record<string, () => void>>({})
  useEffect(() => {
    keyMap.current = {
      b: () => setTool(1), s: () => setTool(-1), e: () => setTool(0),
      d: () => { if (ready) applyPreset(day?.presets.copy_yesterday) },
      c: clear,
      r: () => { if (phase === 'done') replay(); else if (phase !== 'locked') void run() },
      '1': () => pickChip('last'), '2': () => pickChip('summer'), '3': () => pickChip('winter'),
      t: () => pickChip('next'),
      '0': () => { if (range && !busy) setPickerOpen((o) => !o) },
      ...(phase === 'running' || phase === 'opening' ? { escape: skip } : {}),
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || !visible.current || isTyping(e.target)) return
      const fn = keyMap.current[e.key.toLowerCase()]
      if (!fn) return
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    addEventListener('keydown', onKey, { capture: true })
    return () => removeEventListener('keydown', onKey, { capture: true })
  }, [])

  // ---- derived views
  const P = Math.max(day?.battery.power_mw ?? 1, 1e-9)
  const cap = Math.max(day?.cap ?? 1, 1)
  const revealedTo = phase === 'running' ? k : phase === 'done' ? BLOCKS - 1 : -1
  const showSim = sim && sim.date === day?.date ? sim : null
  const showLock = phase === 'locked' && lock && lock.date === day?.date ? lock : null
  const openDay = !!day && day.date === date && day.settled === false
  const sealed = showLock ? false : !showSim || phase === 'paint' || phase === 'settling' || phase === 'opening'

  const youCells: CellView[] | null = useMemo(() => {
    if (!day || !preview) return null
    return intent.map((v, b) => {
      const rev = !!showSim && b <= revealedTo
      const src = rev ? showSim!.plans.you : preview
      const mw = v === 1 ? src.charge[b] : v === -1 ? src.discharge[b] : 0
      return {
        kind: v === 1 ? 'buy' : v === -1 ? 'sell' : 'idle',
        level: Math.min(1, mw / P),
        blocked: v !== 0 && mw < EPS,
        bar: Math.min(1, Math.max(0, (rev ? showSim!.actual[b] : day.yesterday[b]) / cap)),
        actual: rev,
        tick: rev ? Math.min(1, Math.max(0, day.yesterday[b] / cap)) : null,
      }
    })
  }, [day, preview, intent, showSim, revealedTo, P, cap])

  const psCells: CellView[] | null = useMemo(() => {
    if (!day) return null
    if (showLock) {
      // PeakShift's sealed plan for a day nobody knows yet: grey bars are its forecast, ticks yesterday's level.
      const s = showLock.plans.scenario
      return Array.from({ length: BLOCKS }, (_, b): CellView => {
        const net = s.discharge[b] - s.charge[b]
        return {
          kind: net > 1e-6 ? 'sell' : net < -1e-6 ? 'buy' : 'idle',
          level: Math.min(1, Math.abs(net) / P),
          blocked: false,
          bar: Math.min(1, Math.max(0, showLock.forecast.p50[b] / cap)),
          actual: false,
          tick: Math.min(1, Math.max(0, day.yesterday[b] / cap)),
        }
      })
    }
    return Array.from({ length: BLOCKS }, (_, b): CellView => {
      const rev = !!showSim && b <= revealedTo
      if (!rev || !showSim) {
        return { kind: 'idle', level: 0, blocked: false, bar: Math.min(1, Math.max(0, day.yesterday[b] / cap)), actual: false, tick: null }
      }
      const s = showSim.plans.scenario
      const net = s.discharge[b] - s.charge[b]
      return {
        kind: net > 1e-6 ? 'sell' : net < -1e-6 ? 'buy' : 'idle',
        level: Math.min(1, Math.abs(net) / P),
        blocked: false,
        bar: Math.min(1, Math.max(0, showSim.actual[b] / cap)),
        actual: true,
        tick: Math.min(1, Math.max(0, day.yesterday[b] / cap)),
      }
    })
  }, [day, showSim, showLock, revealedTo, P, cap])

  // ---- copy (D-1 comes from the selected date until its own data arrives, never from the previous day's data)
  const yIso = ready ? day.yesterday_date : isoShift(date, -1)
  const yWd = weekday(yIso)
  const dWd = weekday(date)
  const lo = day ? day.battery.soc_min * day.battery.energy_mwh : 0
  const hi = day ? day.battery.soc_max * day.battery.energy_mwh : 1
  const usable = hi - lo

  const leftover = phase === 'done' && !!showSim && showSim.plans.you.leftover_mwh > 0.005
  let readout = ''
  if (day && hover != null) {
    const rev = !!showSim && hover <= revealedTo
    const t = day.time[hover]
    if (showLock) {
      const f = showLock.forecast
      readout = `${weekdayShort(day.date)} ${t} · PeakShift expects ${rsSigned(f.p50[hover])}/MWh (${rsSigned(f.p10[hover])}–${rsSigned(f.p90[hover])}) · yesterday ${rsSigned(day.yesterday[hover])}`
    } else if (rev && showSim) {
      readout = `${weekdayShort(day.date)} ${t} · ${rsSigned(showSim.actual[hover])}/MWh actual · yesterday ${rsSigned(day.yesterday[hover])}`
    } else {
      readout = `${shortDay(day.yesterday_date)} · ${t} · ${rsSigned(day.yesterday[hover])}/MWh (yesterday)`
    }
    const clip = preview?.clipped[hover]
    if (clip && intent[hover] !== 0) {
      const mw = intent[hover] === 1 ? preview!.charge[hover] : preview!.discharge[hover]
      readout += mw < EPS ? ` · ${CLIP_REASON[clip]}: skipped` : ` · ${CLIP_REASON[clip]}: ${mwh2(mw)} MW`
    }
  } else if (day && phase === 'running' && showSim && revealedTo >= 0) {
    readout = `${day.time[revealedTo]} · ${rsSigned(showSim.actual[revealedTo])}/MWh real price · yesterday ${rsSigned(day.yesterday[revealedTo])}`
  } else if (day && phase === 'done' && showSim) {
    const y = showSim.plans.you
    const parts: string[] = []
    // One 20px line: the clause about PeakShift ending empty sits in its row head just below (see `leftover`).
    if (y.n_clipped > 0) parts.push(`${y.n_clipped} ${y.n_clipped === 1 ? 'cell' : 'cells'} trimmed${leftover ? '' : ' by the battery'}`)
    if (leftover) parts.push(`${mwh2(y.leftover_mwh)} MWh left at midnight: bought, never sold, worth ₹0 here`)
    readout = parts.length ? parts.join(' · ') : 'Every cell ran at full power and the battery ended the day empty.'
  } else if (day && showLock) {
    readout = `Point at a cell: PeakShift's forecast for ${weekday(day.date)} beside yesterday's price.`
  } else if (day && phase === 'paint') {
    readout = `Point at a cell to read its price. Bar height = price, up to the ${rsSigned(day.cap)} cap.`
    if (preview) {
      const mwAt = (b: number) => (intent[b] === 1 ? preview.charge[b] : intent[b] === -1 ? preview.discharge[b] : 0)
      const clippedCells = intent.flatMap((v, b) => (v !== 0 && preview.clipped[b] ? [b] : []))
      if (clippedCells.length) {
        const first = clippedCells[0]
        const t = day.time[first]
        const crossed = clippedCells.filter((b) => mwAt(b) < EPS).length
        const short = clippedCells.length - crossed
        const head = `${CLIP_REASON[preview.clipped[first] as Exclude<Clip, ''>]} at ${t}`
        if (crossed === 0) {
          readout = `${head}: that cell runs part-power (${mwh2(mwAt(first))} MW)${short > 1 ? ` · ${short - 1} more trimmed` : ''}`
        } else if (short === 0) {
          readout = `${head}: crossed cells don't run`
        } else {
          readout = `${head}: crossed cells don't run, short cells run part-power`
        }
      }
    }
  }

  const youSoc = showSim && revealedTo >= 0 ? showSim.plans.you.soc[revealedTo] : lo
  const psSoc = showSim && revealedTo >= 0 ? showSim.plans.scenario.soc[revealedTo] : lo
  const youCum = showSim && revealedTo >= 0 ? showSim.plans.you.cum[revealedTo] : 0
  const psCum = showSim && revealedTo >= 0 ? showSim.plans.scenario.cum[revealedTo] : 0
  const clock = day && revealedTo >= 0 ? day.time[revealedTo] : '00:00'
  const live = phase === 'done' && showSim ? (() => { const v = verdict(showSim, day?.longrun ?? null); return `${v.head} ${v.body}` })()
    : showLock ? `Locked in for ${weekday(showLock.date)}. PeakShift's plan is open; both race once IEX clears the day.` : ''

  // The open day is "Tomorrow" when it is (IST), "Today" just after midnight before a refresh, else its weekday.
  const tIst = todayIST()
  const nextLabel = nextDay ? (nextDay === isoShift(tIst, 1) ? 'Tomorrow' : nextDay === tIst ? 'Today' : weekday(nextDay)) : ''
  const chips: { id: ChipId; key: string; label: string; sub: string | null }[] = [
    { id: 'last', key: '1', label: `Last ${weekday(lastDay)}`, sub: dayMonth(lastDay) },
    { id: 'summer', key: '2', label: 'Summer weekday', sub: dayMonth(SUMMER_DAY) },
    { id: 'winter', key: '3', label: 'Winter weekday', sub: dayMonth(WINTER_DAY) },
    ...(nextDay ? [{ id: 'next' as const, key: 'T', label: nextLabel, sub: dayMonth(nextDay) }] : []),
  ]
  const clears = openDay && day ? clearsInfo(day.clears_at, day.yesterday_date) : null
  const restoredHere = restored && restored.date === day?.date && phase === 'paint' && sameIntent(restored.intent, intent) ? restored : null

  const tools: { v: Tool; key: string; label: string; cls: string }[] = [
    { v: 1, key: 'B', label: 'Buy', cls: 'buy' },
    { v: -1, key: 'S', label: 'Sell', cls: 'sell' },
    { v: 0, key: 'E', label: 'Erase', cls: 'erase' },
  ]

  const failed = loadErr && loadErr.date === date
  const lr = day?.longrun ?? null
  const standing = standingLine(lr)

  return (
    <section ref={root} className="gm" id="game" data-own-keys="" aria-labelledby="gm-title">
      <div className="gm-sheet">
        <div className={`gm-frame phase-${phase}`}>
          <header className="gm-head">
            <h2 id="gm-title">Beat the algorithm</h2>
            {import.meta.env.DEV && day?.mock && <span className="gm-stamp mock" title="Dev stand-in (mock=1 in the URL), built from /api/day">Mock</span>}
            {loading && day && <span className="gm-stamp">Loading {shortDay(date)}</span>}
            <div className="gm-chips" role="group" aria-label="Choose a day">
              {chips.map((c) => (
                <button key={c.id} type="button" className={`gm-chip${c.id === 'next' ? ' open' : ''}`} aria-pressed={chip === c.id} disabled={busy} onClick={() => pickChip(c.id)}
                  title={c.id === 'next' ? 'Not cleared at IEX yet: plan it now, race it once the prices are in' : undefined}>
                  <span className="gm-key">{c.key}</span>{c.label}{c.sub && <small>{c.sub}</small>}
                </button>
              ))}
              <div className="gm-pickwrap">
                <button ref={pickBtn} type="button" className="gm-chip gm-pick" aria-pressed={chip === 'pick'} aria-haspopup="dialog" aria-expanded={pickerOpen}
                  aria-label={chip === 'pick' && picked ? `Pick a date: ${dayMonthYear(picked)}` : 'Pick a date'} title="Pick a date (0)"
                  disabled={busy || !range} onClick={() => setPickerOpen((o) => !o)}>
                  <span className="gm-key">0</span>
                  <svg className="gm-cal" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="3" width="13" height="11.5" /><path d="M1.5 6.5h13M5 1v3.5M11 1v3.5" /></svg>
                  {/* A picked day can fall in any of three years, so it carries its year. */}
                  {chip === 'pick' && picked && <small className="gm-picked">{dayMonthYear(picked)}</small>}
                  <svg className="gm-chev" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" /></svg>
                </button>
                {pickerOpen && range && (
                  <DatePicker value={date} start={range.start} end={range.end} open={range.open ?? []} today={tIst}
                    onPick={pickDate} onRandom={pickRandom} onClose={closePicker} anchor={pickBtn} />
                )}
              </div>
            </div>
          </header>

          {phase === 'done' && showSim && lr ? (
            // After the reveal the top line turns from "why this is fair" to "what the long run says".
            <p className="gm-fair done">
              <b>Over {lr.n_days} days</b> ({dayMonthYear(lr.period[0])} – {dayMonthYear(lr.period[1])}), planned the day before, PeakShift kept{' '}
              <b className="n">{pct1(lr.peakshift)}</b> [{(lr.peakshift_ci[0] * 100).toFixed(1)}–{(lr.peakshift_ci[1] * 100).toFixed(1)}] of the hindsight profit.
              Copying yesterday&rsquo;s best hours kept <b className="n">{pct1(lr.copy_yesterday)}</b>.
            </p>
          ) : restoredHere ? (
            <p className="gm-fair">
              <b>Your plan locked {shortDay(restoredHere.at.slice(0, 10))}, {clockIST(restoredHere.at)}</b> is back.{' '}
              {openDay ? <>Press R to seal it again beside PeakShift&rsquo;s plan.</> : <>{dWd}&rsquo;s prices have cleared since: press R to race it on them.</>}
            </p>
          ) : openDay && clears ? (
            <p className="gm-fair">
              <b>Shading = {yWd} {dayMonth(yIso)}&rsquo;s real prices,</b> the latest IEX has cleared.{' '}
              {clears.future
                ? <>{dWd}&rsquo;s prices clear around 1 pm {clears.when}: nobody knows them yet, PeakShift included.</>
                : <>IEX published {dWd}&rsquo;s prices after 1 pm {clears.when}: refresh the data to race them.</>}
            </p>
          ) : (
            <p className="gm-fair">
              <b>Shading = {yWd} {dayMonth(yIso)}&rsquo;s prices,</b> known when bids for {dWd} closed. PeakShift used data up to the same day. {dWd}&rsquo;s real prices appear as the day plays.
            </p>
          )}

          {failed ? (
            <div className="gm-error" role="alert">
              <p>
                {loadErr.kind === 'offline' ? "The PeakShift API isn't reachable. Start it with start.bat."
                  : loadErr.kind === 'outdated' ? loadErr.msg
                  : `No game for ${shortDay(date)}. ${loadErr.msg}`}
              </p>
              <div className="gm-error-actions">
                <button type="button" className="gm-btn" onClick={() => setReload((n) => n + 1)}>Retry</button>
                {loadErr.kind === 'rejected' && date !== lastDay && <button type="button" className="gm-btn" onClick={() => pickChip('last')}>Back to {shortDay(lastDay)}</button>}
              </div>
            </div>
          ) : (
            <>
              <div className="gm-you">
                <div className="gm-rowhead">
                  <span className="gm-name">You</span>
                  <div className="gm-tools" role="group" aria-label="Paint tool">
                    {tools.map((t) => (
                      <button key={t.key} type="button" className={`gm-tool ${t.cls}`} aria-pressed={tool === t.v} onClick={() => setTool(t.v)} aria-keyshortcuts={t.key}>
                        <i aria-hidden="true">{t.key}</i>{t.label}
                      </button>
                    ))}
                  </div>
                  <div className="gm-presets">
                    <button type="button" className="gm-btn" disabled={!ready || busy} onClick={() => applyPreset(day?.presets.copy_yesterday)} aria-keyshortcuts="D">
                      <span className="gm-key">D</span>Copy yesterday&rsquo;s best hours
                    </button>
                    <button type="button" className="gm-btn" disabled={!ready || busy} onClick={() => applyPreset(day?.presets.noon_rule)}>Noon → 6 pm</button>
                    <button type="button" className="gm-btn" disabled={busy || !painted} onClick={clear} aria-keyshortcuts="C">
                      <span className="gm-key">C</span>Clear
                    </button>
                  </div>
                </div>
                <HourLabels where="top" />
                {preview ? <SocStrip soc={preview.soc} lo={lo} hi={hi} upTo={phase === 'running' ? revealedTo : null} /> : <div className="gm-socstrip" />}
                <GameGrid
                  cells={youCells}
                  label={`Your plan for ${day ? weekday(day.date) : 'the day'}: 96 fifteen-minute blocks`}
                  paintable={!!day && !busy}
                  playhead={phase === 'running' ? revealedTo : null}
                  onStroke={stroke}
                  onHover={setHover}
                  onInteract={onInteract}
                  describedBy="gm-readout"
                />
              </div>

              <p className="gm-readout" id="gm-readout">{readout}</p>

              <div className="gm-ps">
                <div className="gm-rowhead">
                  <span className="gm-name">PeakShift</span>
                  <span className="gm-planned">
                    planned from data up to {shortDay(yIso)}
                    {leftover && <b> · its plan must end the day empty too</b>}
                  </span>
                </div>
                <GameGrid
                  cells={psCells}
                  label={showLock ? `PeakShift's sealed plan for ${weekday(showLock.date)}, from its forecast`
                    : sealed ? `PeakShift's plan, sealed until you ${openDay ? 'lock in' : 'run'}` : "PeakShift's plan at actual prices"}
                  sealed={sealed}
                  opening={phase === 'opening'}
                  sealText={phase === 'settling' && slow ? (openDay ? 'Sealing…' : 'Settling…') : openDay ? 'Sealed until you lock in' : 'Sealed until you run'}
                  playhead={phase === 'running' ? revealedTo : null}
                  onHover={sealed ? undefined : setHover}
                />
                <HourLabels where="bottom" />
              </div>

              <div className="gm-foot">
                <span className="gm-legend"><i className="lg-y" />Grey bar: yesterday&rsquo;s price{showLock ? <>; on PeakShift&rsquo;s row, its forecast</> : null}</span>
                {openDay
                  ? <span className="gm-legend"><i className="lg-open" />Real prices: not cleared yet</span>
                  : <span className="gm-legend"><i className="lg-a" /><span>Ink bar: the real price, <span className="gm-long">revealed </span>as the day plays</span></span>}
                <span className="gm-legend"><i className="lg-t" />Tick: yesterday&rsquo;s level</span>
                {chip === 'winter' && <span className="gm-footnote">On days like this the textbook plan works; most days aren&rsquo;t like this.</span>}
              </div>
            </>
          )}

          <aside className="gm-side" aria-label="Game status">
            {phase === 'done' && showSim ? (
              <Results sim={showSim} longrun={day?.longrun ?? null} onReplay={replay} onAnother={another} onRandom={pickRandom} onPlan={toPlan} />
            ) : showLock ? (
              <div className="gm-locked">
                <div className="gm-plane ink">
                  <p className="h">Locked in for {weekday(showLock.date)} {dayMonth(showLock.date)}</p>
                  <p className="t">
                    Both plans are sealed.{' '}
                    {(() => {
                      const ci = clearsInfo(showLock.clears_at, isoShift(showLock.date, -1))
                      const wd = weekday(showLock.date)
                      return ci.future ? `${wd}’s prices clear around 1 pm ${ci.when}; nobody knows them until then.` : `IEX has published ${wd}’s prices: refresh the data to race them.`
                    })()}
                  </p>
                </div>
                <div className="gm-figs">
                  <div className="gm-fig you">
                    <span className="k">You plan to sell</span>
                    <span className="v">{mwh2(showLock.plans.you.mwh_discharged)}<small> MWh</small></span>
                    <span className="c">after buying {mwh2(showLock.plans.you.mwh_charged)} MWh</span>
                    <span />
                  </div>
                  <div className="gm-fig ps">
                    <span className="k">PeakShift plans to sell</span>
                    <span className="v">{mwh2(showLock.plans.scenario.mwh_discharged)}<small> MWh</small></span>
                    <span className="c">after buying {mwh2(showLock.plans.scenario.mwh_charged)} MWh</span>
                    <span />
                  </div>
                </div>
                <p className="gm-hint">Same call (buy, sell or wait) in <b>{showLock.agree_blocks}</b> of 96 blocks.</p>
                <p className="gm-note">This browser keeps your plan. Once {weekday(showLock.date)}&rsquo;s prices are in, open the day again and press R: it races PeakShift&rsquo;s on the real prices.</p>
                <div className="gm-lock-actions">
                  <button type="button" className="gm-btn" onClick={toPaint}>Edit plan</button>
                  <button type="button" className="gm-btn" onClick={() => pickChip('last')}>Race {dayMonth(lastDay)}</button>
                </div>
              </div>
            ) : (phase === 'running' || phase === 'opening') && !lock ? (
              <div className="gm-race">
                <div className="gm-clock">
                  <span className="k">{day ? `${weekday(day.date)} ${dayMonth(day.date)}` : ''} · real prices</span>
                  <span className="v"><GridNumber value={clock} cell="calc(var(--c) / 3.6)" animate={false} label={`Clock ${clock}`} /></span>
                </div>
                <div className="gm-counter you">
                  <span className="k">You</span>
                  <span className="v"><GridNumber value={rsSigned(youCum)} cell="calc(var(--c) / 6)" animate={false} label={`You ${rsSigned(youCum)}`} /></span>
                  {day && <SocMeter soc={youSoc} battery={day.battery} label="Your battery" />}
                </div>
                <div className="gm-counter ps">
                  <span className="k">PeakShift</span>
                  <span className="v"><GridNumber value={rsSigned(psCum)} cell="calc(var(--c) / 6)" animate={false} label={`PeakShift ${rsSigned(psCum)}`} /></span>
                  {day && <SocMeter soc={psSoc} battery={day.battery} label="PeakShift battery" />}
                </div>
                <button type="button" className="gm-btn" onClick={skip} aria-keyshortcuts="Escape"><span className="gm-key">Esc</span>Skip to the end</button>
              </div>
            ) : (
              <div className="gm-paint">
                <ol className="gm-instr">
                  <li>Paint teal cells to buy, coral cells to sell.</li>
                  <li>Each cell runs 15 minutes at full power.</li>
                  {openDay
                    ? <li>Lock in seals your plan beside PeakShift&rsquo;s; they race once IEX clears {dWd}.</li>
                    : <li>Run plays {dWd}&rsquo;s real prices against PeakShift.</li>}
                </ol>
                {!failed && (
                  <>
                    <dl className="gm-energy" aria-label="Energy check">
                      {/* "/ 1.80" reads as a limit, so it shows only while the total is within one battery's worth
                          (buying again after selling can put more than that through the battery in a day). */}
                      <div><dt>Charged</dt><dd>{preview ? mwh2(preview.charged) : '—'}<small>{preview && preview.charged <= usable + 0.005 ? ` / ${mwh2(usable)}` : ''} MWh</small></dd></div>
                      <div><dt>Sold</dt><dd>{preview ? mwh2(preview.sold) : '—'}<small> MWh</small></dd></div>
                      <div><dt>Left at midnight</dt><dd className={preview && preview.leftover > 0.005 ? 'warn' : undefined}>{preview ? mwh2(preview.leftover) : '—'}<small> MWh</small></dd></div>
                      <div><dt>Trimmed</dt><dd>{preview ? preview.nClipped : '—'}<small> {preview?.nClipped === 1 ? 'cell' : 'cells'}</small></dd></div>
                    </dl>
                    {day && <p className="gm-hint">About <b>{day.full_power_blocks.buy}</b> buy cells fill the battery; about <b>{day.full_power_blocks.sell}</b> sell cells empty it.</p>}
                  </>
                )}
                <button type="button" className="gm-run" disabled={!ready || busy} onClick={() => void run()} aria-keyshortcuts="R">
                  {phase === 'settling' ? (slow ? (openDay ? 'Sealing…' : 'Settling…') : 'Sending…') : openDay ? `Lock in ${dWd}` : `Run ${dWd}`}<span className="gm-key">R</span>
                </button>
                {nudge && !painted && <p className="gm-note" role="alert">Paint a few cells first, or press D to copy yesterday&rsquo;s best hours.</p>}
                {runErr && <p className="gm-note err" role="alert">{runErr}</p>}
              </div>
            )}
            {standing && phase !== 'done' && !runErr && !(nudge && !painted) && <p className="gm-standing quiet">{standing}</p>}
          </aside>

          <div className="gm-sr" role="status" aria-live="polite">{live}</div>
        </div>
      </div>
    </section>
  )
}

export default Game

