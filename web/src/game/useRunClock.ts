import { useEffect, useRef, useState } from 'react'

/** Time-based requestAnimationFrame playhead over `blocks` blocks.
 *  While `running`, calls onFrame(k) each time the block index changes and onDone() at the end.
 *  A new `runKey` restarts the clock. StrictMode-safe: the start time lives inside the effect,
 *  and the frame is cancelled on cleanup and unmount. */
export function useRunClock(opts: {
  running: boolean
  runKey: number
  durationMs: number
  blocks: number
  onFrame: (k: number) => void
  onDone: () => void
}) {
  const { running, runKey, durationMs, blocks } = opts
  const cb = useRef({ onFrame: opts.onFrame, onDone: opts.onDone })
  useEffect(() => { cb.current = { onFrame: opts.onFrame, onDone: opts.onDone } })

  useEffect(() => {
    if (!running) return
    let raf = 0
    let last = -1
    const t0 = performance.now()
    const tick = (now: number) => {
      const p = durationMs > 0 ? Math.min(1, (now - t0) / durationMs) : 1
      const k = Math.min(blocks - 1, Math.floor(p * blocks))
      if (k !== last) { last = k; cb.current.onFrame(k) }
      if (p >= 1) { cb.current.onDone(); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [running, runKey, durationMs, blocks])
}

/** Live prefers-reduced-motion flag. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}
