import { memo, type CSSProperties, type ReactNode } from 'react'

/** Numerals built from cells on a 5×7 matrix: the 96-cell thesis applied to type.
 *  Off-cells stay visible as a tint, so an empty or loading figure still shows its frame. */
const GLYPHS: Record<string, string> = {
  '0': '.###. #...# #...# #...# #...# #...# .###.',
  '1': '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
  '2': '.###. #...# ....# ...#. ..#.. .#... #####',
  '3': '.###. #...# ....# ..##. ....# #...# .###.',
  '4': '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
  '5': '##### #.... ####. ....# ....# #...# .###.',
  '6': '..##. .#... #.... ####. #...# #...# .###.',
  '7': '##### ....# ...#. ..#.. .#... .#... .#...',
  '8': '.###. #...# #...# .###. #...# #...# .###.',
  '9': '.###. #...# #...# .#### ....# ...#. .##..',
  '+': '..... ..#.. ..#.. ##### ..#.. ..#.. .....',
  '−': '..... ..... ..... ##### ..... ..... .....',
  '×': '..... #...# .#.#. ..#.. .#.#. #...# .....',
  '%': '##... ##..# ...#. ..#.. .#... #..## ...##',
  '/': '....# ....# ...#. ..#.. .#... #.... #....',
  // Slanted tail, two cells wide: a one-cell comma reads as a decimal point ("₹10.284") on a projector.
  ',': '.. .. .. .. .# .# #.',
  '.': '. . . . . . #',
  ':': '. . # . # . .',
}
const ROWS: Record<string, string[]> = Object.fromEntries(Object.entries(GLYPHS).map(([k, v]) => [k, v.split(' ')]))

type Tok = { kind: 'g' | 'u' | 's'; text: string }
function tokenize(v: string): Tok[] {
  const out: Tok[] = []
  for (const ch of v.replace(/-/g, '−')) {
    const kind: Tok['kind'] = ch === ' ' ? 's' : ROWS[ch] ? 'g' : 'u'
    const last = out[out.length - 1]
    if (last && last.kind === kind) last.text += ch
    else out.push({ kind, text: ch })
  }
  return out
}

function Run({ text, empty, scale = 1 }: { text: string; empty: boolean; scale?: number }) {
  const on: ReactNode[] = [], off: ReactNode[] = []
  const chars = [...text]
  let x = 0
  chars.forEach((ch, i) => {
    const rows = ROWS[ch]
    const w = rows[0].length
    rows.forEach((row, r) => {
      for (let c = 0; c < w; c++) {
        const lit = !empty && row[c] === '#'
        const col = x + c
        ;(lit ? on : off).push(
          <rect key={`${i}.${r}.${c}`} x={col * 10} y={r * 10} width={8} height={8}
            style={lit ? ({ ['--col' as string]: col } as CSSProperties) : undefined} />,
        )
      }
    })
    x += w + (i < chars.length - 1 ? 1 : 0)
  })
  return (
    <svg viewBox={`0 0 ${x * 10} 70`} aria-hidden shapeRendering="crispEdges"
      style={{ width: `calc(var(--gc) * ${x * scale})`, height: `calc(var(--gc) * ${7 * scale})` }}>
      <g className="gn-off">{off}</g>
      <g className="gn-on">{on}</g>
    </svg>
  )
}

export type GridTone = 'ink' | 'blue' | 'dim' | 'paper' | 'orange'

/** value: the figure to draw ('₹12,572', '97.7%', '21/96'). null/undefined draws the placeholder as an empty matrix.
 *  cell: px or any CSS length for one matrix cell. animate: rebuild column by column when the value changes. */
export const GridNumber = memo(function GridNumber({
  value, placeholder = '000', cell = 6, tone = 'ink', label, animate = true, sup, className,
}: {
  value?: string | null; placeholder?: string; cell?: number | string; tone?: GridTone; label?: string
  animate?: boolean; sup?: string; className?: string
}) {
  const empty = value == null
  const shown = empty ? placeholder : value
  const toks = tokenize(shown)
  const aria = label ?? (empty ? 'Loading' : sup ? `${shown} to the power ${sup}` : shown)
  return (
    <span role="img" aria-label={aria}
      className={`gn gn-${tone}${animate ? ' gn-anim' : ''}${className ? ` ${className}` : ''}`}
      style={{ ['--gc' as string]: typeof cell === 'number' ? `${cell}px` : cell }}>
      {toks.map((t, i) =>
        t.kind === 'g' ? <Run key={`${i}:${t.text}`} text={t.text} empty={empty} />
          : t.kind === 's' ? <span key={i} className="gn-space" aria-hidden />
            : <span key={i} className="gn-unit" aria-hidden>{t.text}</span>,
      )}
      {sup && <span className="gn-sup" aria-hidden><Run key={sup} text={sup} empty={empty} scale={0.55} /></span>}
    </span>
  )
})
