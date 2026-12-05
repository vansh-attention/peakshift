import type { StepDef } from '../lib/scroll'

/** Fallbacks only: the server's meta.story_day / meta.demo_day win (env-overridable there). */
export const STORY_DAY_FALLBACK = '2026-12-02'
export const GAME_DAY_FALLBACK = '2026-11-29'
/** IEX day-ahead market price ceiling, ₹/MWh (CERC cap in force across the whole data window). */
export const CAP_RS = 10000

/** Stage manifests: [step, weight in viewport heights]. Scrubs finish by 85% of their step. */
export const DAY_STEPS: readonly StepDef[] = [
  ['a', 1], ['b1', 1], ['b2', 1.2], ['b3', 1], ['b4', 1], ['b5', 2.2], ['b6', 1.3], ['b7', 1.2],
]
export const HOW_STEPS: readonly StepDef[] = [['c1', 1], ['c2', 1], ['c3', 1]]
export const PROOF_STEPS: readonly StepDef[] = [['e1', 1.2], ['e2', 1.6]]

/** Presenter beats, in order (clicker PgDn/PgUp walks them). stage+step for pinned beats, el for plain sections. */
export type Beat = { key: string; stage?: string; step?: string; el?: string; duration?: number }
export const BEATS: Beat[] = [
  { key: 'hero', stage: 'day', step: 'a', duration: 0.9 },
  { key: 'prices', stage: 'day', step: 'b1' },
  { key: 'shades', stage: 'day', step: 'b2', duration: 1.6 },
  { key: 'solar', stage: 'day', step: 'b3' },
  { key: 'cap', stage: 'day', step: 'b4' },
  { key: 'battery', stage: 'day', step: 'b5', duration: 3.2 },
  { key: 'early', stage: 'day', step: 'b6', duration: 1.4 },
  { key: 'optimise', stage: 'day', step: 'b7' },
  { key: 'forecast', stage: 'how', step: 'c1', duration: 1.4 },
  { key: 'plan', stage: 'how', step: 'c2', duration: 1.4 },
  { key: 'settle', stage: 'how', step: 'c3', duration: 1.4 },
  { key: 'game', el: 'beat' },
  { key: 'proof', stage: 'proof', step: 'e1', duration: 1.4 },
  { key: 'adds-up', stage: 'proof', step: 'e2', duration: 2.2 },
  { key: 'business', el: 'business' },
  { key: 'cta', el: 'cta' },
]
