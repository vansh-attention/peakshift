"""Turn a painted day of intents into battery flows, block by block.

The game lets a person mark each 15-minute block as buy (+1), sell (-1) or idle (0). Every
marked block runs at full power and the physics trims it:

    charge     c = min(P, headroom / (eta * DT))                 clipped "full" when trimmed
    discharge  d = min(P, available * eta / DT, cycle_left * eta / DT)
                                                                clipped "empty" or "cycle"
    soc_t = clamp(soc_{t-1} + eta * c * DT - d * DT / eta, lo, hi)

These are the same Battery, DT, eta = sqrt(rte) and cycle cap (energy drawn from storage) as
the LP in optimize/dispatch.py, so a painted plan and an optimised plan are valued by the one
scorer, `schedule_value`, at actual prices. Energy left in the battery at midnight earns nothing.
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import pandas as pd

from peakshift.optimize.dispatch import DT, Battery, naive_schedule, schedule_value

EPS = 1e-9
N_BLOCKS = 96
CLIPS = ("", "full", "empty", "cycle")


def _check_intent(intent) -> np.ndarray:
    a = np.asarray(intent)
    if a.ndim != 1:
        raise ValueError(f"intent must be 1-D, got shape {a.shape}")
    if a.dtype == bool or not np.issubdtype(a.dtype, np.number):
        raise ValueError("intent must be numbers in {-1, 0, 1}")
    if not np.isin(a, (-1, 0, 1)).all():
        raise ValueError("intent values must be -1 (sell), 0 (idle) or 1 (buy)")
    return a.astype(int)


def _run(a: np.ndarray, b: Battery) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str], float]:
    """The physics loop on a checked int array: charge, discharge, soc, clipped, energy drawn."""
    n = len(a)
    p = b.power_mw
    eta = b.eta
    lo = b.soc_min * b.energy_mwh
    hi = b.soc_max * b.energy_mwh
    budget = b.cycles_per_day * (b.soc_max - b.soc_min) * b.energy_mwh  # energy drawn, like the LP

    soc = b.soc_start * b.energy_mwh
    drawn = 0.0
    ch = np.zeros(n)
    dis = np.zeros(n)
    socs = np.zeros(n)
    clipped = [""] * n
    for t, x in enumerate(a.tolist()):
        c = d = 0.0
        if x == 1:
            c = min(p, max(0.0, hi - soc) / (eta * DT))
            if c < p - EPS:
                clipped[t] = "full"
        elif x == -1:
            by_soc = max(0.0, soc - lo) * eta / DT
            by_cycle = max(0.0, budget - drawn) * eta / DT
            d = min(p, by_soc, by_cycle)
            if d < p - EPS:
                clipped[t] = "cycle" if by_cycle < by_soc - EPS else "empty"
        if c < EPS:
            c = 0.0
        if d < EPS:
            d = 0.0
        soc = min(hi, max(lo, soc + eta * c * DT - d * DT / eta))
        drawn += d * DT / eta
        ch[t], dis[t], socs[t] = c, d, soc
    return ch, dis, socs, clipped, drawn


def simulate_intent(intent, battery: Battery = Battery()) -> pd.DataFrame:
    """Run one day of intents through the battery.

    Returns a frame with columns block, intent, charge_mw, discharge_mw, soc_mwh (at the END
    of each block) and clipped ("" | "full" | "empty" | "cycle").
    """
    a = _check_intent(intent)
    n = len(a)
    ch, dis, socs, clipped, _ = _run(a, battery)
    return pd.DataFrame({
        "block": np.arange(n),
        "intent": a,
        "charge_mw": ch,
        "discharge_mw": dis,
        "soc_mwh": socs,
        "clipped": clipped,
    })


def leftover_mwh(sim: pd.DataFrame, battery: Battery = Battery()) -> float:
    """Energy still stored at midnight above the starting level: it earns nothing."""
    if len(sim) == 0:
        return 0.0
    left = float(sim["soc_mwh"].iloc[-1]) - battery.soc_start * battery.energy_mwh
    return left if left > EPS else 0.0


def net_cash_path(schedule: pd.DataFrame, actual, battery: Battery = Battery()) -> np.ndarray:
    """Per-block ₹ at ACTUAL prices, net of wear. Sums to schedule_value(...)['net_rs']."""
    a = np.asarray(actual, dtype=float)
    c = schedule["charge_mw"].to_numpy(dtype=float)
    d = schedule["discharge_mw"].to_numpy(dtype=float)
    return a * (d - c) * DT - battery.deg_cost_rs_per_mwh * d * DT


def _buy_then_sell(k_buy: int, k_sell: int, b: Battery) -> tuple[int, int, float]:
    """Paint k_buy buys then k_sell sells: blocks that move energy (buy, sell) and MWh drawn."""
    a = np.r_[np.ones(k_buy, dtype=int), -np.ones(k_sell, dtype=int)]
    ch, dis, _, _, drawn = _run(a, b)
    return int((ch > 0).sum()), int((dis > 0).sum()), drawn


@lru_cache(maxsize=64)
def _full_power_blocks(b: Battery, n: int) -> tuple[int, int]:
    n_buy, _, _ = _buy_then_sell(n, 0, b)
    k = min(n_buy, n - 1)
    _, n_sell, _ = _buy_then_sell(k, n - k, b)
    return n_buy, n_sell


def full_power_blocks(battery: Battery = Battery(), n: int = N_BLOCKS) -> tuple[int, int]:
    """Blocks that move energy when you paint buy from the start of the day until the battery is
    full (buy), then sell until nothing more comes out (sell): (8, 7) by default.

    Counted by the simulator itself, so the cycle cap (cycles_per_day < 1 sells fewer blocks) and
    the length of the day both count.
    """
    if n < 1:
        return 0, 0
    return _full_power_blocks(battery, int(n))


def preset_noon_rule(n: int = 96, buy=(12, 14), sell=(18, 20)) -> np.ndarray:
    """A person's rule of thumb: buy 12:00-14:00, sell 18:00-20:00."""
    out = np.zeros(n, dtype=int)
    out[buy[0] * 4: buy[1] * 4] = 1
    out[sell[0] * 4: sell[1] * 4] = -1
    return out


def _window_sums(x: np.ndarray, k: int) -> np.ndarray:
    """Sum of every contiguous window of length k; index = window start."""
    cs = np.concatenate([[0.0], np.cumsum(x)])
    return cs[k:] - cs[:-k]


@lru_cache(maxsize=64)
def _copy_lengths(b: Battery, n: int) -> tuple[int, int]:
    """Buy and sell window lengths for the copier, such that every painted cell moves energy.

    Start from the blocks that fill the battery. If the buys plus the sells that empty it do not
    fit in the day (long-duration batteries), buy less. Then drop buys whose energy the cycle cap
    would leave unsold (cycles_per_day < 1). (8, 7) for the default battery.
    """
    if n < 2:
        return 0, 0
    kb = min(_buy_then_sell(n, 0, b)[0], n - 1)
    ks = 0
    while kb > 0:
        # one block more than the rest of the day, to see whether the sells would spill over
        _, ks, drawn = _buy_then_sell(kb, n - kb + 1, b)
        if kb + ks <= n:
            break
        kb -= 1
    if kb == 0 or ks == 0:
        return 0, 0
    while kb > 1:
        _, ks2, drawn2 = _buy_then_sell(kb - 1, n - kb + 2, b)
        if drawn2 < drawn - EPS:
            break
        kb, ks, drawn = kb - 1, ks2, drawn2
    return kb, ks


def preset_copy_yesterday(yesterday, battery: Battery = Battery()) -> np.ndarray:
    """Copy yesterday's shape: buy its cheapest window, then sell its dearest window after that.

    Window lengths come from `_copy_lengths` (the blocks to fill and to empty the battery, 8 and 7
    by default, trimmed to fit the day and the cycle cap). If no sell window fits after the
    cheapest buy window, pick the buy-then-sell pair with the widest price spread instead. The
    buys always come first, so the sells never start from an empty battery.
    """
    y = np.asarray(yesterday, dtype=float)
    n = len(y)
    out = np.zeros(n, dtype=int)
    kb, ks = _copy_lengths(battery, n)
    if kb == 0 or ks == 0:
        return out
    b0 = int(np.argmin(_window_sums(y, kb)))
    b1 = b0 + kb
    if b1 + ks <= n:
        s0 = b1 + int(np.argmax(_window_sums(y[b1:], ks)))
    else:
        buy_sums, sell_sums = _window_sums(y, kb), _window_sums(y, ks)
        best, pick = -np.inf, None
        for start in range(n - kb - ks + 1):
            j = start + kb + int(np.argmax(sell_sums[start + kb:]))
            spread = sell_sums[j] - buy_sums[start]
            if spread > best:
                best, pick = spread, (start, j)
        if pick is None:  # no finite prices to compare
            return out
        b0, s0 = pick
        b1 = b0 + kb
    out[b0:b1] = 1
    out[s0:s0 + ks] = -1
    return out


def fixed_rule_schedule(battery: Battery = Battery()) -> pd.DataFrame:
    """The fixed-hours rule (dispatch.naive_schedule), never selling energy it did not store.

    naive_schedule caps the charge rate at P but sizes the discharge from the target energy, so
    with more than about 4.3 hours of storage per MW it would draw more than it bought and the
    SoC would go below the floor. Scale its even discharge down to what was actually stored.
    A no-op whenever the charge rate is not capped (the default battery included).
    """
    s = naive_schedule(battery)
    eta = battery.eta
    stored = float(s["charge_mw"].sum()) * DT * eta
    drawn = float(s["discharge_mw"].sum()) * DT / eta
    if drawn > stored + EPS:
        s = s.copy()
        s["discharge_mw"] = s["discharge_mw"] * (stored / drawn)
    return s


def score_intent(intent, actual, battery: Battery = Battery()) -> dict:
    """Simulate an intent and value it at actual prices (convenience for scripts and tests)."""
    sim = simulate_intent(intent, battery)
    return {**schedule_value(sim, actual, battery), "leftover_mwh": leftover_mwh(sim, battery)}
