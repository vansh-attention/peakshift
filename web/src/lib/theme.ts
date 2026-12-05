/** Colour roles for SVG charts, read from the CSS tokens (styles/tokens.css) so charts never hard-code hex.
 *  Fallbacks mirror the tokens for the first paint before stylesheets resolve. */
const FALLBACK = {
  ink: '#1a1a1a', muted: '#5e5e5e', quiet: '#858585', hairline: '#b0b0b0', hairlineSoft: '#dbdbdb', ground: '#fcfcfc',
  abyss: '#001f24', deepTeal: '#00525f', teal: '#267c86', mistTeal: '#96c1c5', coral: '#e76e50', coralInk: '#b4472b', ochre: '#8a6d1f',
} as const
type Key = keyof typeof FALLBACK
const VAR: Record<Key, string> = {
  ink: '--ink', muted: '--muted', quiet: '--quiet', hairline: '--hairline', hairlineSoft: '--hairline-soft', ground: '--ground',
  abyss: '--abyss', deepTeal: '--deep-teal', teal: '--teal', mistTeal: '--mist-teal', coral: '--coral', coralInk: '--coral-ink', ochre: '--ochre',
}

let cache: Record<Key, string> | null = null
export function palette(): Record<Key, string> {
  if (cache) return cache
  if (typeof document === 'undefined') return { ...FALLBACK }
  const cs = getComputedStyle(document.documentElement)
  const out = {} as Record<Key, string>
  for (const k of Object.keys(FALLBACK) as Key[]) out[k] = cs.getPropertyValue(VAR[k]).trim() || FALLBACK[k]
  if (cs.getPropertyValue('--ink').trim()) cache = out
  return out
}

/** Series roles shared by every chart: PeakShift is the answer, hindsight the reference, yesterday and the rule compare. */
export type SeriesRole = 'peakshift' | 'hindsight' | 'yesterday' | 'rule' | 'buy' | 'sell' | 'cap' | 'band' | 'axis' | 'grid' | 'label'
export function series(role: SeriesRole): string {
  const p = palette()
  switch (role) {
    case 'peakshift': return p.deepTeal
    case 'hindsight': return p.ink
    case 'yesterday': return p.ochre
    case 'rule': return p.quiet
    case 'buy': return p.teal
    case 'sell': return p.coral
    case 'cap': return p.coralInk
    case 'band': return p.mistTeal
    case 'axis': return p.hairline
    case 'grid': return p.hairlineSoft
    case 'label': return p.muted
  }
}
