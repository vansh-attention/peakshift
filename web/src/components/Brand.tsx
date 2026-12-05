/** The PeakShift wordmark: a two-cell mark (a hatched teal cell that buys, a coral cell that sells, in that order, the
 *  way the day runs) beside the name. One component for the console top bar and the landing top bar; it is always a
 *  button that goes home. Colour follows `currentColor` on the name, so dark top bars only recolour the text. */
export function Wordmark({ onClick, label, className }: { onClick: () => void; label: string; className?: string }) {
  return (
    <button type="button" className={`wordmark${className ? ` ${className}` : ''}`} onClick={onClick} aria-label={label}>
      <span className="wm-mark" aria-hidden><i className="wm-buy" /><i className="wm-sell" /></span>
      <span className="wm-name">PeakShift</span>
    </button>
  )
}
