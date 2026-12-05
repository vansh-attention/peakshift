import type { GameBattery } from './gameApi'
import { mwh2 } from './fmt'

const CELL_MWH = 0.1 // one meter cell = 0.1 MWh of the usable band (18 cells for 1 MW / 2 MWh)

/** Battery charge as a row of 0.1 MWh cells; the last cell fills partly. */
export function SocMeter({ soc, battery, label }: { soc: number; battery: GameBattery; label: string }) {
  const lo = battery.soc_min * battery.energy_mwh
  const hi = battery.soc_max * battery.energy_mwh
  const n = Math.max(1, Math.min(36, Math.round((hi - lo) / CELL_MWH)))
  const per = (hi - lo) / n
  const stored = Math.max(0, Math.min(hi - lo, soc - lo))
  const filled = stored / per
  return (
    <div className="gm-meter" role="img" aria-label={`${label}: ${mwh2(stored)} of ${mwh2(hi - lo)} MWh stored`}>
      <div className="gm-meter-k"><span>{label}</span><b>{mwh2(stored)}<small> / {mwh2(hi - lo)} MWh</small></b></div>
      <div className="gm-meter-cells" style={{ ['--n' as string]: n }}>
        {Array.from({ length: n }, (_, i) => (
          <i key={i} style={{ ['--f' as string]: Math.max(0, Math.min(1, filled - i)) }} />
        ))}
      </div>
    </div>
  )
}
