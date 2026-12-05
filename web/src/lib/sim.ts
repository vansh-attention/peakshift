/** Battery physics for the "Beat the algorithm" painting preview.
 *
 *  A line-for-line port of src/peakshift/simulate.py `simulate_intent`: every painted block runs
 *  at full power and the physics trims it. No prices and no rupees here; the server scores. */

export type Clip = '' | 'full' | 'empty' | 'cycle'

export type SimBattery = {
  power_mw: number
  energy_mwh: number
  rte: number
  soc_min: number
  soc_max: number
  soc_start: number
  cycles_per_day: number
}

export type SimOut = {
  charge: number[]      // MW per block
  discharge: number[]   // MW per block
  soc: number[]         // MWh at the END of each block
  clipped: Clip[]
  leftover: number      // MWh above the starting level at midnight (earns nothing)
  charged: number       // MWh put into storage (eta * c * DT, summed)
  sold: number          // MWh delivered to the grid (d * DT, summed)
  nClipped: number      // blocks that ran below full power
}

export const DT = 0.25
export const EPS = 1e-9

export function simulateIntent(intent: number[], battery: SimBattery): SimOut {
  const n = intent.length
  const p = battery.power_mw
  const eta = Math.sqrt(battery.rte)
  const lo = battery.soc_min * battery.energy_mwh
  const hi = battery.soc_max * battery.energy_mwh
  const budget = battery.cycles_per_day * (battery.soc_max - battery.soc_min) * battery.energy_mwh

  let soc = battery.soc_start * battery.energy_mwh
  let drawn = 0
  let charged = 0
  let sold = 0
  let nClipped = 0
  const charge = new Array<number>(n).fill(0)
  const discharge = new Array<number>(n).fill(0)
  const socs = new Array<number>(n).fill(0)
  const clipped = new Array<Clip>(n).fill('')

  for (let t = 0; t < n; t++) {
    let c = 0
    let d = 0
    if (intent[t] === 1) {
      c = Math.min(p, Math.max(0, hi - soc) / (eta * DT))
      if (c < p - EPS) clipped[t] = 'full'
    } else if (intent[t] === -1) {
      const bySoc = (Math.max(0, soc - lo) * eta) / DT
      const byCycle = (Math.max(0, budget - drawn) * eta) / DT
      d = Math.min(p, bySoc, byCycle)
      if (d < p - EPS) clipped[t] = byCycle < bySoc - EPS ? 'cycle' : 'empty'
    }
    if (c < EPS) c = 0
    if (d < EPS) d = 0
    soc = Math.min(hi, Math.max(lo, soc + eta * c * DT - (d * DT) / eta))
    drawn += (d * DT) / eta
    charge[t] = c
    discharge[t] = d
    socs[t] = soc
    charged += eta * c * DT
    sold += d * DT
    if (clipped[t]) nClipped++
  }

  const leftover = n ? Math.max(0, socs[n - 1] - battery.soc_start * battery.energy_mwh) : 0
  return { charge, discharge, soc: socs, clipped, leftover, charged, sold, nClipped }
}

/** Full-power blocks to fill (buy) and to empty (sell) the usable band: (8, 7) for 1 MW / 2 MWh / 88%. */
export function fullPowerBlocks(battery: SimBattery): { buy: number; sell: number } {
  const eta = Math.sqrt(battery.rte)
  const usable = (battery.soc_max - battery.soc_min) * battery.energy_mwh
  const buy = Math.ceil(usable / (eta * battery.power_mw * DT) - EPS)
  const sell = Math.ceil((usable * eta) / (battery.power_mw * DT) - EPS)
  return { buy: Math.max(buy, 0), sell: Math.max(sell, 0) }
}

/** Largest absolute difference between two equal-length arrays (Infinity if lengths differ). */
export function maxAbsDiff(a: number[], b: number[]): number {
  if (a.length !== b.length) return Infinity
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]))
  return m
}
