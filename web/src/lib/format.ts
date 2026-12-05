// Indian number formatting: ₹1,23,456 · ₹4.1 lakh · ₹1.5 Cr
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const rs = (v: number | null | undefined) => (v == null ? '—' : `₹${inr.format(Math.round(v))}`)
export const num = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v)
export const pct = (v: number | null | undefined, d = 1) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`)
export function rsShort(v: number | null | undefined): string {
  if (v == null) return '—'
  const a = Math.abs(v), s = v < 0 ? '−' : ''
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(1)} lakh`
  return `${s}₹${inr.format(Math.round(a))}`
}
export const longDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
