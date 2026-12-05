import type { LongRun, SimResult } from './gameApi'
import { dayMonthYear, pct1, rsAbs, rsSigned } from './fmt'

/** The verdict sentence for the outcome plane and the aria-live announcement. */
export function verdict(sim: SimResult, longrun: LongRun | null): { tone: 'orange' | 'ink'; head: string; body: string } {
  const { you, scenario, perfect } = sim.plans
  const vs = sim.result.vs_scenario_rs
  const lost = you.net_rs < 0 ? `You lost ${rsAbs(you.net_rs)}: bought dear or sold cheap. ` : ''
  if (sim.result.outcome === 'loss') {
    return {
      tone: 'orange',
      head: `PeakShift +${rsAbs(vs)}`,
      body: lost
        ? `${lost}PeakShift kept ${pct1(scenario.capture)} of the perfect-hindsight ${rsSigned(perfect.net_rs)}.`
        : `It kept ${pct1(scenario.capture)} of the perfect-hindsight ${rsSigned(perfect.net_rs)}; you kept ${pct1(you.capture)}.`,
    }
  }
  if (sim.result.outcome === 'tie') {
    return {
      tone: 'ink',
      head: `Dead heat, within ${rsAbs(vs)}.`,
      body: `${lost}On easy days a careful human matches the optimiser; the value is in the hard days.`,
    }
  }
  const base = longrun
    ? `It happens: copying yesterday's best hours earns more on ${Math.round(longrun.copier_wins_share * 100)}% of days, usually by a little (${rsAbs(longrun.copier_win_avg_rs)} on average). When PeakShift is ahead, it is by ${rsAbs(longrun.peakshift_win_avg_rs)} on average.`
    : 'It happens on easy days, when yesterday is a good guide to today.'
  return { tone: 'ink', head: `You beat PeakShift by ${rsAbs(vs)} today.`, body: `${lost}${base}` }
}

/** "Over 977 days (…), planned the day before, PeakShift kept 97.7% [97.3–98.0] …" */
export function standingLine(lr: LongRun | null): string | null {
  if (!lr) return null
  const ci = `${(lr.peakshift_ci[0] * 100).toFixed(1)}–${(lr.peakshift_ci[1] * 100).toFixed(1)}`
  return `Over ${lr.n_days} days (${dayMonthYear(lr.period[0])} – ${dayMonthYear(lr.period[1])}), planned the day before, PeakShift kept ${pct1(lr.peakshift)} [${ci}] of the hindsight profit. Copying yesterday's best hours kept ${pct1(lr.copy_yesterday)}.`
}
