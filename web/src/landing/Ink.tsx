import type { CSSProperties } from 'react'

/** Ink reveal: a claim's words settle from hairline grey to ink, one after another, when their step arrives.
 *  Time-based (CSS animation on the step's visibility selector in landing.css), never scroll-scrubbed, so a clicker
 *  jump always lands on fully inked text. Reduced motion shows ink at once. */
export function Ink({ text, from = 0 }: { text: string; from?: number }) {
  const words = text.split(' ')
  return (
    <>
      {words.map((w, i) => (
        <span key={i} className="ink-w" style={{ ['--wi' as string]: from + i } as CSSProperties}>
          {w}{i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  )
}
