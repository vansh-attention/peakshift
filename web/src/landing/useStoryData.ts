import { useEffect, useState } from 'react'
import { api, type Day, type Finance, type Market, type Meta, type Plan, type Proof } from '../lib/api'
import { financeBody, merchantLakh } from '../lib/assumptions'
import { CAP_RS, STORY_DAY_FALLBACK } from './story'

const DEFAULT_BATTERY = { power: 1, energy: 2, rte: 0.88, cycles: 1, wear: 500 }
const TIMEOUT_MS = 6000

export type Story = {
  day: Day
  /** Round trip for the day request (5 schedules solved + valued), measured here. */
  ms: number
  min: number; max: number; minAt: number; maxAt: number
  bins: number[]          // actual price shade 0..4 per block
  fbins: number[] | null  // P50 forecast shade on the same scale
  cheap: number[]         // the cheapest blocks: as many as the battery can buy at full power
  cap: number[]           // blocks that cleared at the ceiling
  cum: number[]           // 97 values, running net ₹ of the hindsight plan (cum[0] = 0)
  combos: { mant: string; exp: string }
}

/** Running ₹ at actual prices, net of wear: the server's cum when present, else recomputed the same way. */
export function runningCash(plan: Plan, actual: number[], wear: number): number[] {
  const server = (plan as Plan & { cum?: number[] }).cum
  if (server?.length === 96) return [0, ...server]
  const out = [0]
  for (let b = 0; b < 96; b++) {
    out.push(out[b] + ((plan.discharge[b] - plan.charge[b]) * actual[b] - wear * plan.discharge[b]) * 0.25)
  }
  return out
}

function derive(day: Day, ms: number): Story {
  const a = day.actual
  const min = Math.min(...a), max = Math.max(...a)
  const bin = (v: number) => Math.max(0, Math.min(4, Math.floor(((v - min) / Math.max(1, max - min)) * 5)))
  const bat = day.battery
  const usable = bat.energy_mwh * (bat.soc_max - bat.soc_min)
  const nBuy = Math.max(1, Math.ceil(usable / (Math.sqrt(bat.rte) * bat.power_mw * 0.25) - 1e-9))
  const order = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const log = 96 * Math.log10(3)
  const exp = Math.floor(log)
  return {
    day, ms,
    min, max, minAt: a.indexOf(min), maxAt: a.indexOf(max),
    bins: a.map(bin),
    fbins: day.p50 ? day.p50.map(bin) : null,
    cheap: order.slice(0, nBuy).map(([, i]) => i).sort((x, y) => x - y),
    cap: a.flatMap((v, i) => (v >= CAP_RS - 1e-6 ? [i] : [])),
    cum: runningCash(day.plans.perfect, a, bat.deg_cost_rs_per_mwh),
    combos: { mant: (10 ** (log - exp)).toFixed(1), exp: String(exp) },
  }
}

export type StoryData = {
  story: Story | null
  market: Market | null
  fin: { ps: Finance; rule: Finance } | null
  offline: boolean
}

export function useStoryData(meta: Meta | null, proof: Proof | null): StoryData {
  const [story, setStory] = useState<Story | null>(null)
  const [market, setMarket] = useState<Market | null>(null)
  const [fin, setFin] = useState<StoryData['fin']>(null)
  const [offline, setOffline] = useState(false)
  const date = meta?.story_day ?? STORY_DAY_FALLBACK

  useEffect(() => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    const t0 = performance.now()
    api.day(date, DEFAULT_BATTERY, ctl.signal)
      .then((d) => setStory(derive(d, Math.round(performance.now() - t0))))
      .catch(() => { if (!ctl.signal.aborted || performance.now() - t0 >= TIMEOUT_MS - 50) setOffline(true) })
    fetch('/api/market', { signal: ctl.signal }).then((r) => (r.ok ? r.json() : null)).then((m) => m && setMarket(m)).catch(() => {})
    return () => { clearTimeout(timer); ctl.abort() }
  }, [date])

  const psRev = proof?.strategies?.scenario?.rs_per_mw_year as number | undefined
  const ruleRev = proof?.strategies?.naive_rule?.rs_per_mw_year as number | undefined
  useEffect(() => {
    if (!psRev || !ruleRev) return
    let live = true
    Promise.all([api.finance(financeBody(merchantLakh(psRev))), api.finance(financeBody(merchantLakh(ruleRev)))])
      .then(([ps, rule]) => { if (live) setFin({ ps, rule }) })
      .catch(() => {})
    return () => { live = false }
  }, [psRev, ruleRev])

  return { story, market, fin, offline }
}
