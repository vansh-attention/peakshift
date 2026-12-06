import { useId } from 'react'

/** The PeakShift mark: two cells on a step. The hatched teal cell sits low (buy in the cheap trough), the coral cell
 *  sits high (sell into the peak), which is the whole idea, energy shifted up the price curve. The same geometry, on
 *  a dark tile, is the favicon (public/favicon.svg). Sized in em so it scales with the name beside it. */
export function Mark({ className }: { className?: string }) {
  const hatch = `wm-hatch-${useId().replace(/:/g, '')}`
  return (
    <svg className={`wm-mark${className ? ` ${className}` : ''}`} viewBox="0 0 22 22" aria-hidden focusable="false">
      <defs>
        <pattern id={hatch} width="3.5" height="3.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="3.5" height="3.5" fill="var(--mist-teal)" />
          <rect width="2.5" height="3.5" fill="var(--teal)" />
        </pattern>
      </defs>
      <rect className="wm-buy" x="0" y="12" width="10" height="10" fill={`url(#${hatch})`} />
      <rect className="wm-sell" x="12" y="0" width="10" height="10" fill="var(--sell)" />
    </svg>
  )
}

/** The PeakShift wordmark: the mark beside the name, "Peak" in regular and "Shift" in light. One component for the
 *  console top bar and the landing top bar; it is always a button that goes home. Colour follows `currentColor` on the
 *  name, so dark top bars only recolour the text; the mark keeps its buy and sell colours everywhere. */
export function Wordmark({ onClick, label, className }: { onClick: () => void; label: string; className?: string }) {
  return (
    <button type="button" className={`wordmark${className ? ` ${className}` : ''}`} onClick={onClick} aria-label={label}>
      <Mark />
      <span className="wm-name">Peak<span className="wm-light">Shift</span></span>
    </button>
  )
}
