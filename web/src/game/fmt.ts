/** Formatters for the game. Real minus sign (U+2212), Indian digit grouping, deterministic date labels. */
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const MINUS = '−'

/** ₹12,345 · −₹1,234 */
export function rsSigned(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  const r = Math.round(v)
  return `${r < 0 ? MINUS : ''}₹${inr.format(Math.abs(r))}`
}
/** ₹1,234 (magnitude only) */
export const rsAbs = (v: number) => `₹${inr.format(Math.abs(Math.round(v)))}`
export const pct1 = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? '—' : `${v < 0 ? MINUS : ''}${Math.abs(v * 100).toFixed(1)}%`
export const mwh2 = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2)

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return { y, m: m - 1, d, wd: dt.getUTCDay() }
}
/** Saturday */
export const weekday = (iso: string) => WD[parts(iso).wd]
/** Sat */
export const weekdayShort = (iso: string) => WD[parts(iso).wd].slice(0, 3)
/** 28 Nov */
export const dayMonth = (iso: string) => { const p = parts(iso); return `${p.d} ${MON[p.m]}` }
/** 28 Nov 2026 */
export const dayMonthYear = (iso: string) => { const p = parts(iso); return `${p.d} ${MON[p.m]} ${p.y}` }
/** Sat 28 Nov */
export const shortDay = (iso: string) => `${weekdayShort(iso)} ${dayMonth(iso)}`
/** Apr 2024 */
export const monthYear = (iso: string) => { const p = parts(iso); return `${MON[p.m]} ${p.y}` }

/** Today's date in India (the market's clock), YYYY-MM-DD, whatever the viewer's time zone. */
export const todayIST = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
/** 06:41, India time */
export const clockIST = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))

export function isoShift(iso: string, days: number): string {
  const { y, m, d } = parts(iso)
  return new Date(Date.UTC(y, m, d + days)).toISOString().slice(0, 10)
}
export function daysBetween(a: string, b: string): number {
  const pa = parts(a), pb = parts(b)
  return Math.round((Date.UTC(pb.y, pb.m, pb.d) - Date.UTC(pa.y, pa.m, pa.d)) / 86400000)
}
