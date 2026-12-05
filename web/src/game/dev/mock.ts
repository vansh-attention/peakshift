/** Dev-only stand-in for GET /api/game and POST /api/simulate, built from /api/day/{date}.
 *  Loaded only by gameApi.ts when import.meta.env.DEV and the page URL carries mock=1
 *  (e.g. #play?mock=1), so a production build never contains it. */
import { DT, fullPowerBlocks, simulateIntent } from '../../lib/sim'
import { ApiError, type BatteryParams, type GameBattery, type GameDay, type LongRun, type PlanOut, type SimResult, type YouPlan } from '../gameApi'

type DayPlan = { charge: number[]; discharge: number[]; soc: number[]; gross_rs: number; wear_rs: number; net_rs: number; mwh_discharged: number; capture: number | null }
type DayPayload = {
  date: string; battery: GameBattery; time: string[]; actual: number[]; has_forecast: boolean
  p10?: number[]; p50?: number[]; p90?: number[]; naive1?: number[]
  plans: { perfect: DayPlan; naive_rule: DayPlan; scenario?: DayPlan }
}
type MetaPayload = { forecast_start: string; forecast_end: string }
type ProofPayload = { strategies?: Record<string, { capture?: number; capture_ci?: [number, number] }> }

const qs = (b: BatteryParams) => `power=${b.power}&energy=${b.energy}&rte=${b.rte}&cycles=${b.cycles}&wear=${b.wear}`
const dayCache = new Map<string, Promise<DayPayload>>()
let metaCache: Promise<MetaPayload> | null = null
let proofCache: Promise<ProofPayload | null> | null = null

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url)
  const ct = r.headers.get('content-type') ?? ''
  if (!ct.includes('json')) throw new ApiError(r.status, `HTTP ${r.status}`)
  const body = await r.json()
  if (!r.ok) throw new ApiError(r.status, typeof body?.detail === 'string' ? body.detail : `HTTP ${r.status}`)
  return body as T
}

function dayPayload(date: string, b: BatteryParams): Promise<DayPayload> {
  const key = `${date}?${qs(b)}`
  let p = dayCache.get(key)
  if (!p) {
    p = getJson<DayPayload>(`/api/day/${date}?${qs(b)}`)
    p.catch(() => dayCache.delete(key))
    dayCache.set(key, p)
  }
  return p
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function isoShift(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

function windowSums(x: number[], k: number): number[] {
  const out: number[] = []
  let s = 0
  for (let i = 0; i < x.length; i++) {
    s += x[i]
    if (i >= k) s -= x[i - k]
    if (i >= k - 1) out.push(s)
  }
  return out
}
const argmin = (a: number[]) => a.reduce((bi, v, i) => (v < a[bi] ? i : bi), 0)
const argmax = (a: number[]) => a.reduce((bi, v, i) => (v > a[bi] ? i : bi), 0)

/** Mirrors simulate.preset_copy_yesterday: cheapest buy window, then the dearest sell window after it. */
function presetCopyYesterday(y: number[], nBuy: number, nSell: number): number[] {
  const n = y.length
  const out = new Array<number>(n).fill(0)
  if (nBuy <= 0 || n === 0) return out
  const b0 = argmin(windowSums(y, nBuy))
  const b1 = b0 + nBuy
  for (let i = b0; i < b1; i++) out[i] = 1
  if (nSell <= 0) return out
  let s0 = -1
  if (b1 + nSell <= n) {
    s0 = b1 + argmax(windowSums(y.slice(b1), nSell))
  } else {
    const sums = windowSums(y, nSell)
    let best = -Infinity
    sums.forEach((v, s) => { if ((s + nSell <= b0 || s >= b1) && v > best) { best = v; s0 = s } })
  }
  if (s0 >= 0) for (let i = s0; i < s0 + nSell; i++) out[i] = -1
  return out
}

/** Mirrors simulate.preset_noon_rule: buy 12:00-14:00, sell 18:00-20:00. */
const presetNoonRule = () => Array.from({ length: 96 }, (_, t) => (t >= 48 && t < 56 ? 1 : t >= 72 && t < 80 ? -1 : 0))

export async function mockGame(date: string, b: BatteryParams, signal?: AbortSignal): Promise<GameDay> {
  metaCache ??= getJson<MetaPayload>('/api/meta')
  proofCache ??= getJson<ProofPayload>('/api/proof').catch(() => null)
  const [day, meta, proof] = await Promise.all([dayPayload(date, b), metaCache, proofCache])
  signal?.throwIfAborted()
  if (!day.has_forecast || !day.naive1 || !day.p10 || !day.p50 || !day.p90) {
    throw new ApiError(404, `No forecast for ${date}: pick a day from ${meta.forecast_start} to ${meta.forecast_end}.`)
  }
  const fpb = fullPowerBlocks(day.battery)
  const s = proof?.strategies
  const isDefault = b.power === 1 && b.energy === 2 && b.rte === 0.88 && b.cycles === 1 && b.wear === 500
  const longrun: LongRun | null = isDefault && s?.scenario?.capture != null ? {
    // Placeholders for the copier and noon figures: the real ones come only from /api/game.
    n_days: 977,
    period: [meta.forecast_start, meta.forecast_end],
    peakshift: s.scenario.capture,
    peakshift_ci: s.scenario.capture_ci ?? [s.scenario.capture, s.scenario.capture],
    yesterday_lp: s.forecast_naive1?.capture ?? 0,
    fixed_rule: s.naive_rule?.capture ?? 0,
    // Same values as the live /api/game long-run block (977 days, checked 5 Dec 2026).
    copy_yesterday: 0.936, noon_rule: 0.686,
    copier_wins_share: 0.337, copier_win_avg_rs: 166, peakshift_win_avg_rs: 801,
    p10_capture: { peakshift: 0.923, copy_yesterday: 0.788 },
  } : null
  return {
    date: day.date,
    weekday: weekdayOf(day.date),
    yesterday_date: isoShift(day.date, -1),
    time: day.time,
    yesterday: day.naive1,
    cap: 10000,
    forecast: { p10: day.p10, p50: day.p50, p90: day.p90 },
    battery: day.battery,
    full_power_blocks: fpb,
    presets: { copy_yesterday: presetCopyYesterday(day.naive1, fpb.buy, fpb.sell), noon_rule: presetNoonRule() },
    range: { start: meta.forecast_start, end: meta.forecast_end },
    longrun,
    mock: true,
  }
}

function cashPath(charge: number[], discharge: number[], actual: number[], wear: number) {
  const cash = actual.map((a, t) => a * (discharge[t] - charge[t]) * DT - wear * discharge[t] * DT)
  let run = 0
  const cum = cash.map((v) => (run += v))
  return { cash, cum }
}

export async function mockSimulate(date: string, intent: number[], b: BatteryParams, signal?: AbortSignal): Promise<SimResult> {
  const day = await dayPayload(date, b)
  signal?.throwIfAborted()
  if (!day.plans.scenario || !day.naive1) throw new ApiError(404, `No forecast for ${date}.`)
  const bat = day.battery
  const wear = bat.deg_cost_rs_per_mwh
  const perfectNet = day.plans.perfect.net_rs
  const capture = (net: number) => (perfectNet > 0 ? net / perfectNet : null)
  const withCash = (p: DayPlan): PlanOut => ({ ...p, ...cashPath(p.charge, p.discharge, day.actual, wear), capture: capture(p.net_rs) })

  const sim = simulateIntent(intent, bat)
  const { cash, cum } = cashPath(sim.charge, sim.discharge, day.actual, wear)
  const gross = day.actual.reduce((s, a, t) => s + a * (sim.discharge[t] - sim.charge[t]) * DT, 0)
  const mwh = sim.discharge.reduce((s, d) => s + d * DT, 0)
  const net = gross - wear * mwh
  const you: YouPlan = {
    intent, charge: sim.charge, discharge: sim.discharge, soc: sim.soc, clipped: sim.clipped, cash, cum,
    gross_rs: gross, wear_rs: wear * mwh, net_rs: net, mwh_discharged: mwh, capture: capture(net),
    leftover_mwh: sim.leftover, n_clipped: sim.nClipped,
  }
  const scenario = withCash(day.plans.scenario)
  const vs = net - scenario.net_rs
  const band = 0.005 * perfectNet
  return {
    date: day.date,
    weekday: weekdayOf(day.date),
    battery: bat,
    time: day.time,
    actual: day.actual,
    yesterday: day.naive1,
    plans: { you, scenario, perfect: withCash(day.plans.perfect), naive_rule: withCash(day.plans.naive_rule) },
    result: { vs_scenario_rs: vs, outcome: Math.abs(vs) <= band ? 'tie' : vs > 0 ? 'win' : 'loss', tie_band_rs: band },
    mock: true,
  }
}
