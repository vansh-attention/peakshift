export type Plan = {
  charge: number[]; discharge: number[]; soc: number[]
  gross_rs: number; wear_rs: number; net_rs: number; mwh_discharged: number; capture: number | null
}
export type Battery = {
  power_mw: number; energy_mwh: number; rte: number; soc_min: number; soc_max: number
  soc_start: number; cycles_per_day: number; deg_cost_rs_per_mwh: number
}
export type Day = {
  date: string; battery: Battery; time: string[]; actual: number[]; has_forecast: boolean
  p10?: number[]; p50?: number[]; p90?: number[]; lo80?: number[]; hi80?: number[]; naive1?: number[]
  plans: { perfect: Plan; naive_rule: Plan; scenario?: Plan; forecast?: Plan; yesterday?: Plan }
}
export type Meta = {
  forecast_start: string; forecast_end: string; data_start: string; data_end: string; n_days: number
  battery: Battery; project: Record<string, number>; assumptions: string[]
  /** Game/console demo day and landing-story day (env-overridable on the server). */
  demo_day?: string; story_day?: string
}
export type Market = { months: string[]; hours: number[]; values: number[][]; share_at_cap: number }
export type FinanceMix = {
  capex: number; year1_net: number; npv: number; irr: number | null; payback_years: number | null
  contracted_share: number; breakeven_capex: number
  cashflows: { year: number[]; merchant: number[]; tender: number[]; om: number[]; net: number[] }
}
export type Finance = {
  mixes: { merchant: FinanceMix; tender: FinanceMix; hybrid: FinanceMix }
  tornado: { input: string; low: number; high: number; range: number }[]
}
// proof.json is produced by scripts/export_proof.py; typed loosely and read defensively.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Proof = Record<string, any>

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init)
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}

export const api = {
  meta: () => get<Meta>('/api/meta'),
  market: () => get<Market>('/api/market'),
  proof: () => get<Proof>('/api/proof'),
  day: (date: string, b: { power: number; energy: number; rte: number; cycles: number; wear: number }, signal?: AbortSignal) =>
    get<Day>(`/api/day/${date}?power=${b.power}&energy=${b.energy}&rte=${b.rte}&cycles=${b.cycles}&wear=${b.wear}`, { signal }),
  finance: (p: Record<string, number>) =>
    get<Finance>('/api/finance', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }),
}
