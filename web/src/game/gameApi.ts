/** API types and fetchers for the "Beat the algorithm" game (contract: GET /api/game/{date}, POST /api/simulate).
 *
 *  The game talks only to the real endpoints. In dev, adding mock=1 to the page URL (e.g. #play?mock=1)
 *  swaps in a stand-in built from /api/day when the API running locally predates the game routes;
 *  the stand-in lives in ./dev/mock.ts and is never part of a production build. */
import type { Clip } from '../lib/sim'

export type GameBattery = {
  power_mw: number; energy_mwh: number; rte: number; soc_min: number; soc_max: number
  soc_start: number; cycles_per_day: number; deg_cost_rs_per_mwh: number
}

export type LongRun = {
  n_days: number
  period: [string, string]
  peakshift: number
  peakshift_ci: [number, number]
  yesterday_lp: number
  fixed_rule: number
  copy_yesterday: number
  noon_rule: number
  copier_wins_share: number
  copier_win_avg_rs: number
  peakshift_win_avg_rs: number
  p10_capture: { peakshift: number; copy_yesterday: number }
}

export type GameDay = {
  date: string
  weekday: string
  /** False for a day IEX has not cleared yet: it is planned and locked now, raced once its prices arrive. */
  settled?: boolean
  /** When IEX publishes an open day's prices (about 1 pm IST the day before), ISO with offset; null once cleared. */
  clears_at?: string | null
  yesterday_date: string
  time: string[]
  yesterday: number[]
  cap: number
  forecast: { p10: number[]; p50: number[]; p90: number[] }
  battery: GameBattery
  full_power_blocks: { buy: number; sell: number }
  presets: { copy_yesterday: number[]; noon_rule: number[] }
  /** start–end: cleared days; open: days after them that can be planned before IEX clears them. */
  range: { start: string; end: string; open?: string[] }
  longrun: LongRun | null
  /** Set only by the dev stand-in. */
  mock?: boolean
}

/** POST /api/lock: both plans sealed for a day nobody knows the prices of yet. Nothing is scored. */
export type LockResult = {
  date: string
  weekday: string
  settled: false
  clears_at: string
  battery: GameBattery
  time: string[]
  yesterday: number[]
  forecast: { p10: number[]; p50: number[]; p90: number[] }
  plans: {
    you: { intent: number[]; charge: number[]; discharge: number[]; soc: number[]; clipped: Clip[]; leftover_mwh: number; n_clipped: number; mwh_charged: number; mwh_discharged: number }
    scenario: { charge: number[]; discharge: number[]; soc: number[]; mwh_charged: number; mwh_discharged: number }
  }
  agree_blocks: number
}

export type PlanOut = {
  charge: number[]; discharge: number[]; soc: number[]; cash: number[]; cum: number[]
  gross_rs: number; wear_rs: number; net_rs: number; mwh_discharged: number; capture: number | null
}

export type YouPlan = PlanOut & {
  intent: number[]; clipped: Clip[]; leftover_mwh: number; n_clipped: number
}

export type Outcome = 'win' | 'tie' | 'loss'

export type SimResult = {
  date: string
  weekday: string
  battery: GameBattery
  time: string[]
  actual: number[]
  yesterday: number[]
  plans: { you: YouPlan; scenario: PlanOut; perfect: PlanOut; naive_rule: PlanOut }
  result: { vs_scenario_rs: number; outcome: Outcome; tie_band_rs: number }
  /** Set only by the dev stand-in. */
  mock?: boolean
}

/** offline: nothing answered (or the dev proxy failed); outdated: an API answered but has no game routes;
 *  rejected: the API answered with a reason (a day without prices or forecast, a bad request). */
export type ApiErrorKind = 'offline' | 'outdated' | 'rejected'

export class ApiError extends Error {
  status: number
  kind: ApiErrorKind
  constructor(status: number, message: string, kind: ApiErrorKind = 'rejected') {
    super(message)
    this.status = status
    this.kind = kind
  }
}

/** True when the route itself is missing (SPA HTML fallback, or a 404/405 that names no date). */
function routeMissing(r: Response, detail: unknown): boolean {
  const ct = r.headers.get('content-type') ?? ''
  if (r.ok && !ct.includes('json')) return true
  if (r.status === 405) return true
  if (r.status === 404) return typeof detail !== 'string' || !/\d{4}-\d{2}-\d{2}/.test(detail)
  return false
}

const MISSING = Symbol('missing')

async function call<T>(url: string, init?: RequestInit): Promise<T | typeof MISSING> {
  let r: Response
  try {
    r = await fetch(url, init)
  } catch (e) {
    if (init?.signal?.aborted) throw e
    throw new ApiError(0, 'The PeakShift API did not answer.', 'offline')
  }
  const ct = r.headers.get('content-type') ?? ''
  const body: unknown = ct.includes('json') ? await r.json().catch(() => null) : null
  const detail = body && typeof body === 'object' && 'detail' in body ? (body as { detail: unknown }).detail : undefined
  if (routeMissing(r, detail)) return MISSING
  if (!r.ok) {
    if (r.status >= 500 && typeof detail !== 'string') throw new ApiError(r.status, `The PeakShift API failed (HTTP ${r.status}).`, 'offline')
    const msg = typeof detail === 'string' ? detail : Array.isArray(detail) ? 'The request was rejected.' : `HTTP ${r.status}`
    throw new ApiError(r.status, msg)
  }
  return body as T
}

/** Dev only: mock=1 anywhere in the URL (hash query or search). */
function mockWanted(): boolean {
  return import.meta.env.DEV && typeof location !== 'undefined' && /[?&]mock=1\b/.test(`${location.search}&${location.hash.replace(/^#[^?]*/, '')}`)
}

const outdated = () => new ApiError(501, 'The PeakShift API running here predates the game. Restart it with start.bat.', 'outdated')

export type BatteryParams = { power: number; energy: number; rte: number; cycles: number; wear: number }
export const DEFAULT_PARAMS: BatteryParams = { power: 1, energy: 2, rte: 0.88, cycles: 1, wear: 500 }
const qs = (b: BatteryParams) => `power=${b.power}&energy=${b.energy}&rte=${b.rte}&cycles=${b.cycles}&wear=${b.wear}`

export async function fetchGame(date: string, signal?: AbortSignal, b: BatteryParams = DEFAULT_PARAMS): Promise<GameDay> {
  const res = await call<GameDay>(`/api/game/${date}?${qs(b)}`, { signal })
  if (res !== MISSING) return res
  if (import.meta.env.DEV && mockWanted()) return (await import('./dev/mock')).mockGame(date, b, signal)
  throw outdated()
}

export async function postLock(date: string, intent: number[], signal?: AbortSignal, b: BatteryParams = DEFAULT_PARAMS): Promise<LockResult> {
  const res = await call<LockResult>('/api/lock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, intent, ...b }),
    signal,
  })
  if (res !== MISSING) return res
  throw outdated()
}

/** Plans locked for open days, kept in this browser so they can be raced once the prices clear. */
export type StoredLock = { intent: number[]; at: string }
const LOCKS_KEY = 'peakshift.locks.v1'
function readLocks(): Record<string, StoredLock> {
  try {
    const v = JSON.parse(localStorage.getItem(LOCKS_KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}
export function loadLock(date: string): StoredLock | null {
  const l = readLocks()[date]
  return l && Array.isArray(l.intent) && l.intent.length === 96 && l.intent.every((x) => x === -1 || x === 0 || x === 1) ? l : null
}
export function saveLock(date: string, intent: number[]): StoredLock {
  const lock = { intent: intent.slice(), at: new Date().toISOString() }
  try { localStorage.setItem(LOCKS_KEY, JSON.stringify({ ...readLocks(), [date]: lock })) } catch { /* private mode: the lock lives for this visit only */ }
  return lock
}

export async function postSimulate(date: string, intent: number[], signal?: AbortSignal, b: BatteryParams = DEFAULT_PARAMS): Promise<SimResult> {
  const res = await call<SimResult>('/api/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, intent, ...b }),
    signal,
  })
  if (res !== MISSING) return res
  if (import.meta.env.DEV && mockWanted()) return (await import('./dev/mock')).mockSimulate(date, intent, b, signal)
  throw outdated()
}
