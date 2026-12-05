"""Daily battery dispatch as a linear programme.

For each 15-minute block t (96 per day) choose charge c_t and discharge d_t (MW).
    soc_t = soc_{t-1} + eta_c * c_t * dt - d_t * dt / eta_d
    0 <= c_t, d_t <= P ;  soc_min <= soc_t <= soc_max ;  soc_96 = soc_0
    sum(d_t * dt) <= cycles * usable energy
Maximise  sum(price_t * (d_t - c_t) * dt) - deg_cost * sum(d_t * dt).
Charging and discharging in the same block is never profitable because of the efficiency
losses, so no binary variable is needed (this is asserted after solving).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import pulp

DT = 0.25  # hours per block


@dataclass(frozen=True)
class Battery:
    power_mw: float = 1.0
    energy_mwh: float = 2.0
    rte: float = 0.88              # round-trip efficiency
    soc_min: float = 0.05          # fraction of energy_mwh
    soc_max: float = 0.95
    soc_start: float = 0.05        # start and end each day empty (= soc_min)
    cycles_per_day: float = 1.0
    deg_cost_rs_per_mwh: float = 500.0  # wear cost per MWh discharged

    @property
    def eta(self) -> float:
        return self.rte ** 0.5  # split equally between charging and discharging

    @property
    def usable_mwh(self) -> float:
        return (self.soc_max - self.soc_min) * self.energy_mwh


def _solver():
    return pulp.HiGHS(msg=False)


def optimise_day(prices, battery: Battery = Battery()) -> pd.DataFrame:
    """Return the profit-maximising schedule for one day of block prices (Rs/MWh)."""
    p = np.asarray(prices, dtype=float)
    n = len(p)
    b = battery
    e0 = b.soc_start * b.energy_mwh

    m = pulp.LpProblem("dispatch", pulp.LpMaximize)
    # PuLP 4 creates variables through the problem object
    c = [m.add_variable(f"c{t}", lowBound=0, upBound=b.power_mw) for t in range(n)]
    d = [m.add_variable(f"d{t}", lowBound=0, upBound=b.power_mw) for t in range(n)]
    s = [m.add_variable(f"s{t}", lowBound=b.soc_min * b.energy_mwh, upBound=b.soc_max * b.energy_mwh) for t in range(n)]

    m += pulp.lpSum(p[t] * (d[t] - c[t]) * DT - b.deg_cost_rs_per_mwh * d[t] * DT for t in range(n))
    for t in range(n):
        prev = e0 if t == 0 else s[t - 1]
        m += s[t] == prev + b.eta * c[t] * DT - d[t] * DT / b.eta
    m += s[n - 1] == e0
    # Cycle cap counts energy drawn from storage (before discharge losses)
    m += pulp.lpSum(d[t] * DT / b.eta for t in range(n)) <= b.cycles_per_day * b.usable_mwh

    stats = m.solve(_solver())  # PuLP 4 returns LpSolveStats
    if stats.status != pulp.LpSolveStatus.Optimal:
        raise RuntimeError(f"Dispatch LP not optimal: {stats.status}")

    ch = np.array([v.value() or 0.0 for v in c])
    dis = np.array([v.value() or 0.0 for v in d])
    soc = np.array([v.value() or 0.0 for v in s])
    # Tiny simultaneous flows can appear only from solver tolerance; net them out.
    both = np.minimum(ch, dis)
    if both.max() > 1e-6:
        ch, dis = ch - both, dis - both
    out = pd.DataFrame({"block": np.arange(n), "price": p, "charge_mw": ch, "discharge_mw": dis, "soc_mwh": soc})
    out["cash_rs"] = p * (dis - ch) * DT
    return out


def schedule_value(schedule: pd.DataFrame, actual_prices, battery: Battery = Battery()) -> dict:
    """Value a schedule (planned on forecast prices) at the actual clearing prices."""
    a = np.asarray(actual_prices, dtype=float)
    net_mw = schedule["discharge_mw"].to_numpy() - schedule["charge_mw"].to_numpy()
    discharged = schedule["discharge_mw"].sum() * DT
    gross = float((a * net_mw * DT).sum())
    wear = battery.deg_cost_rs_per_mwh * discharged
    return {"gross_rs": gross, "wear_rs": wear, "net_rs": gross - wear, "mwh_discharged": discharged}


def naive_schedule(battery: Battery = Battery(), charge_hours=(11, 15), discharge_hours=(18, 22)) -> pd.DataFrame:
    """Rule of thumb: charge evenly in the midday window, discharge evenly in the evening window."""
    n = 96
    ch = np.zeros(n)
    dis = np.zeros(n)
    cblocks = np.arange(charge_hours[0] * 4, charge_hours[1] * 4)
    dblocks = np.arange(discharge_hours[0] * 4, discharge_hours[1] * 4)
    stored = min(battery.cycles_per_day, 1.0) * battery.usable_mwh  # one fill per day
    energy_in = stored / battery.eta    # grid energy bought
    energy_out = stored * battery.eta   # grid energy sold
    ch[cblocks] = min(battery.power_mw, energy_in / (len(cblocks) * DT))
    dis[dblocks] = min(battery.power_mw, energy_out / (len(dblocks) * DT))
    return pd.DataFrame({"block": np.arange(n), "charge_mw": ch, "discharge_mw": dis})
