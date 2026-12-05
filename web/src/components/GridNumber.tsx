import { memo } from 'react'

/** Figures: light tabular numerals (Geist 250) in the clean-room world. Replaces the old 5×7 cell-matrix numerals but
 *  keeps their API, so every call site re-skins by itself. `cell` still sets the size: a figure is as tall as the old
 *  7-cell matrix was. Characters that are not digits or numeric punctuation (₹, units) are set smaller, as a unit. */
const NUMERIC = /[0-9+\-−×%/,.:]/

type Tok = { kind: 'n' | 'u' | 's'; text: string }
function tokenize(v: string): Tok[] {
  const out: Tok[] = []
  for (const ch of v.replace(/-/g, '−')) {
    const kind: Tok['kind'] = ch === ' ' ? 's' : NUMERIC.test(ch) ? 'n' : 'u'
    const last = out[out.length - 1]
    if (last && last.kind === kind) last.text += ch
    else out.push({ kind, text: ch })
  }
  return out
}

export type GridTone = 'ink' | 'blue' | 'dim' | 'paper' | 'orange'

/** value: the figure to draw ('₹12,572', '97.7%', '21/96'). null/undefined shows the placeholder in a quiet tint.
 *  cell: px or any CSS length; the figure is 7 cells tall. animate: the digits settle in when the value changes. */
export const GridNumber = memo(function GridNumber({
  value, placeholder = '000', cell = 6, tone = 'ink', label, animate = true, sup, className,
}: {
  value?: string | null; placeholder?: string; cell?: number | string; tone?: GridTone; label?: string
  animate?: boolean; sup?: string; className?: string
}) {
  const empty = value == null
  const shown = empty ? placeholder : value
  const aria = label ?? (empty ? 'Loading' : sup ? `${shown} to the power ${sup}` : shown)
  const size = typeof cell === 'number' ? `${cell}px` : cell
  return (
    <span role="img" aria-label={aria}
      className={`fig fig-${tone}${animate ? ' fig-anim' : ''}${empty ? ' is-empty' : ''}${className ? ` ${className}` : ''}`}
      style={{ fontSize: `calc(${size} * 9.6)` }}>
      <span key={shown} className="fig-v" aria-hidden>
        {tokenize(shown).map((t, i) =>
          t.kind === 'n' ? <span key={i}>{t.text}</span>
            : t.kind === 's' ? <span key={i}>{' '}</span>
              : <span key={i} className="fig-unit">{t.text}</span>,
        )}
        {sup && <sup className="fig-sup">{sup}</sup>}
      </span>
    </span>
  )
})

export { GridNumber as Figure }
