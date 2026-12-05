"""Adversarial tests for the battery simulator (src/peakshift/simulate.py).

Written from the shared contract only. Every physics claim is checked against an independent
reference implementation of the contract's rules (`ref_sim` below), and against invariants that
must hold whatever the implementation: SoC bounds, energy conservation, the cycle cap, flows that
follow the intent, and that no intent ever beats the perfect-hindsight LP.
"""

from __future__ import annotations

import math
import zlib

import numpy as np
import pandas as pd
import pytest

from peakshift.optimize.dispatch import DT, Battery, optimise_day, schedule_value
from peakshift.simulate import (
    full_power_blocks,
    leftover_mwh,
    net_cash_path,
    preset_copy_yesterday,
    preset_noon_rule,
    simulate_intent,
)

EPS = 1e-9
TOL = 1e-9
N = 96
COLS = {"block", "intent", "charge_mw", "discharge_mw", "soc_mwh", "clipped"}


# ---------------------------------------------------------------- reference model (contract)
def ref_sim(intent, b: Battery):
    """The contract's physics, written out independently."""
    eta = b.rte ** 0.5
    E, P = b.energy_mwh, b.power_mw
    lo, hi = b.soc_min * E, b.soc_max * E
    soc = b.soc_start * E
    budget = b.cycles_per_day * (b.soc_max - b.soc_min) * E
    drawn = 0.0
    ch, dis, socs, clips = [], [], [], []
    for x in intent:
        c = d = 0.0
        clip = ""
        if x == 1:
            c = min(P, max(0.0, hi - soc) / (eta * DT))
            if c < P - EPS:
                clip = "full"
        elif x == -1:
            by_soc = max(0.0, soc - lo) * eta / DT
            by_cycle = max(0.0, budget - drawn) * eta / DT
            d = min(P, by_soc, by_cycle)
            if d < P - EPS:
                clip = "cycle" if by_cycle < by_soc - EPS else "empty"
        if c < EPS:
            c = 0.0
        if d < EPS:
            d = 0.0
        soc = min(max(soc + eta * c * DT - d * DT / eta, lo), hi)
        drawn += d * DT / eta
        ch.append(c)
        dis.append(d)
        socs.append(soc)
        clips.append(clip)
    return np.array(ch), np.array(dis), np.array(socs), clips


def rand_battery(rng) -> Battery:
    return Battery(
        power_mw=float(rng.uniform(0.5, 5.0)),
        energy_mwh=float(rng.uniform(0.5, 8.0)),
        rte=float(rng.uniform(0.6, 1.0)),
        cycles_per_day=float(rng.uniform(0.5, 2.0)),
        deg_cost_rs_per_mwh=float(rng.uniform(0.0, 2000.0)),
    )


def rand_intent(rng, density=None) -> np.ndarray:
    if density is None:
        density = rng.uniform(0.05, 1.0)
    active = rng.random(N) < density
    sign = rng.choice([-1, 1], size=N)
    return np.where(active, sign, 0).astype(int)


def adversarial_intents() -> dict[str, np.ndarray]:
    z = np.zeros(N, dtype=int)
    out = {
        "idle": z.copy(),
        "all_buy": np.ones(N, dtype=int),
        "all_sell": -np.ones(N, dtype=int),
        "alternate_bs": np.array([1, -1] * 48),
        "alternate_sb": np.array([-1, 1] * 48),
        "sell_then_buy": np.r_[-np.ones(48, int), np.ones(48, int)],
        "buy_then_sell": np.r_[np.ones(48, int), -np.ones(48, int)],
        "8b7s_repeated": np.resize(np.r_[np.ones(8, int), -np.ones(7, int)], N),
        "2b2s_repeated": np.resize(np.array([1, 1, -1, -1]), N),
        "last_block_buy": np.r_[z[:-1], 1],
        "first_block_sell": np.r_[-1, z[1:]],
        "buy_9_then_sell_8": np.r_[np.ones(9, int), -np.ones(8, int), np.zeros(N - 17, int)],
    }
    return out


def as_arrays(sim: pd.DataFrame):
    return (sim["charge_mw"].to_numpy(float), sim["discharge_mw"].to_numpy(float),
            sim["soc_mwh"].to_numpy(float), list(sim["clipped"]))


RNG = np.random.default_rng(20261206)
BATTERIES = [Battery()] + [rand_battery(RNG) for _ in range(24)] + [
    Battery(power_mw=0.5, energy_mwh=8.0, rte=0.6, cycles_per_day=0.5),
    Battery(power_mw=5.0, energy_mwh=0.5, rte=1.0, cycles_per_day=2.0),
    Battery(power_mw=1.0, energy_mwh=2.0, rte=1.0, cycles_per_day=1.0),
    Battery(power_mw=1.0, energy_mwh=2.0, rte=0.6, cycles_per_day=2.0),
    Battery(power_mw=2.0, energy_mwh=4.0, rte=0.88, cycles_per_day=0.5),
]


def bid(b: Battery) -> str:
    return f"P{b.power_mw:.2f}_E{b.energy_mwh:.2f}_r{b.rte:.2f}_c{b.cycles_per_day:.2f}"


# ---------------------------------------------------------------- shape and input handling
def test_output_shape_and_columns():
    sim = simulate_intent(np.zeros(N, int), Battery())
    assert isinstance(sim, pd.DataFrame)
    assert COLS <= set(sim.columns), f"missing columns {COLS - set(sim.columns)}"
    assert "clip" not in sim.columns  # would shadow DataFrame.clip
    assert len(sim) == N
    assert list(sim["block"]) == list(range(N))
    assert set(sim["clipped"]) <= {"", "full", "empty", "cycle"}


@pytest.mark.parametrize("kind", ["list", "tuple", "int8", "int64", "series"])
def test_accepts_common_containers(kind):
    base = rand_intent(np.random.default_rng(1))
    x = {"list": base.tolist(), "tuple": tuple(base.tolist()), "int8": base.astype(np.int8),
         "int64": base.astype(np.int64), "series": pd.Series(base)}[kind]
    sim = simulate_intent(x, Battery())
    ref = ref_sim(base, Battery())
    np.testing.assert_allclose(sim["soc_mwh"].to_numpy(float), ref[2], atol=TOL)
    assert list(sim["intent"]) == base.tolist()


def test_does_not_mutate_input():
    x = np.array([1] * 10 + [-1] * 10 + [0] * 76)
    keep = x.copy()
    simulate_intent(x, Battery())
    assert np.array_equal(x, keep)


@pytest.mark.parametrize("bad", [
    [2] + [0] * 95,
    [-2] + [0] * 95,
    [0.5] + [0] * 95,
    [float("nan")] + [0] * 95,
    [float("inf")] + [0] * 95,
    ["1"] + [0] * 95,
    [None] + [0] * 95,
    [[0] * 96],                    # 2-D
    np.zeros((2, 48), dtype=int),  # 2-D
    [True] + [False] * 95,         # booleans are not intents
], ids=["2", "-2", "0.5", "nan", "inf", "str", "None", "2d-list", "2d-array", "bool"])
def test_bad_intent_raises(bad):
    with pytest.raises((ValueError, TypeError)):
        simulate_intent(bad, Battery())


# ---------------------------------------------------------------- physics vs reference
@pytest.mark.parametrize("b", BATTERIES, ids=bid)
def test_matches_reference_on_random_intents(b):
    rng = np.random.default_rng(zlib.crc32(bid(b).encode()))
    intents = [rand_intent(rng) for _ in range(30)] + list(adversarial_intents().values())
    for x in intents:
        sim = simulate_intent(x, b)
        c, d, s, k = as_arrays(sim)
        rc, rd, rs, rk = ref_sim(x, b)
        np.testing.assert_allclose(c, rc, atol=TOL, err_msg=f"charge differs for {x.tolist()}")
        np.testing.assert_allclose(d, rd, atol=TOL, err_msg=f"discharge differs for {x.tolist()}")
        np.testing.assert_allclose(s, rs, atol=TOL, err_msg=f"soc differs for {x.tolist()}")
        assert k == rk, f"clip flags differ for {bid(b)}: {[(i, a, r) for i, (a, r) in enumerate(zip(k, rk)) if a != r]}"


@pytest.mark.parametrize("b", BATTERIES, ids=bid)
def test_invariants_random_and_adversarial(b):
    rng = np.random.default_rng(zlib.crc32(bid(b).encode()) + 7)
    E, P, eta = b.energy_mwh, b.power_mw, b.rte ** 0.5
    lo, hi, start = b.soc_min * E, b.soc_max * E, b.soc_start * E
    budget = b.cycles_per_day * (b.soc_max - b.soc_min) * E
    for x in [rand_intent(rng) for _ in range(40)] + list(adversarial_intents().values()):
        sim = simulate_intent(x, b)
        c, d, s, k = as_arrays(sim)
        assert np.all(np.isfinite(c)) and np.all(np.isfinite(d)) and np.all(np.isfinite(s))
        # bounds
        assert np.all(c >= 0) and np.all(d >= 0)
        assert np.all(c <= P + TOL) and np.all(d <= P + TOL)
        assert np.all(s >= lo - TOL) and np.all(s <= hi + TOL), f"SoC out of [{lo},{hi}]"
        # flows follow the intent
        assert np.all(c[x != 1] == 0), "charge in a block that was not painted buy"
        assert np.all(d[x != -1] == 0), "discharge in a block that was not painted sell"
        assert np.all(np.minimum(c, d) == 0), "charge and discharge in the same block"
        # every unclipped active block runs at full power; idle blocks are never flagged
        for t in range(N):
            if x[t] == 0:
                assert k[t] == "", f"idle block {t} flagged {k[t]!r}"
            elif k[t] == "":
                flow = c[t] if x[t] == 1 else d[t]
                assert abs(flow - P) <= TOL, f"block {t} unflagged but flow {flow} != P {P}"
            else:
                flow = c[t] if x[t] == 1 else d[t]
                assert flow < P - EPS + TOL, f"block {t} flagged {k[t]!r} but ran at full power"
                assert (k[t] == "full") == (x[t] == 1), f"block {t}: flag {k[t]!r} for intent {x[t]}"
        # SoC recursion and energy conservation (no hidden clamp losses)
        prev = np.r_[start, s[:-1]]
        np.testing.assert_allclose(s, prev + eta * c * DT - d * DT / eta, atol=1e-9)
        assert math.isclose((eta * c * DT - d * DT / eta).sum(), s[-1] - start, abs_tol=1e-9)
        # cycle cap on energy drawn from storage
        assert (d * DT / eta).sum() <= budget + 1e-9
        # leftover never negative and earns nothing
        assert leftover_mwh(sim, b) >= 0
        assert math.isclose(leftover_mwh(sim, b), max(0.0, s[-1] - start), abs_tol=1e-9)


def test_idle_does_nothing():
    for b in BATTERIES:
        sim = simulate_intent(np.zeros(N, int), b)
        assert (sim["charge_mw"] == 0).all() and (sim["discharge_mw"] == 0).all()
        assert np.allclose(sim["soc_mwh"], b.soc_start * b.energy_mwh)
        assert (sim["clipped"] == "").all()


def test_default_battery_eight_buys_seven_sells():
    b = Battery()
    x = np.zeros(N, int)
    x[:9] = 1          # 9 buys: the 9th must be fully clipped "full"
    x[20:28] = -1      # 8 sells: the 8th must be fully clipped "empty"
    sim = simulate_intent(x, b)
    c, d, s, k = as_arrays(sim)
    assert (c[:8] > 0).all() and c[8] == 0 and k[8] == "full"
    assert (d[20:27] > 0).all() and d[27] == 0 and k[27] == "empty"
    assert math.isclose(s[8], b.soc_max * b.energy_mwh, abs_tol=1e-9)
    assert math.isclose(s[27], b.soc_min * b.energy_mwh, abs_tol=1e-9)
    assert full_power_blocks(b) == (8, 7)


def test_sell_on_empty_is_flagged_empty_not_cycle():
    sim = simulate_intent(np.r_[-np.ones(5, int), np.zeros(91, int)], Battery())
    assert (sim["discharge_mw"].iloc[:5] == 0).all()
    assert list(sim["clipped"].iloc[:5]) == ["empty"] * 5


def test_cycle_cap_flags_cycle():
    """Half a cycle a day: the cycle cap, not the SoC, stops the sells after a full charge."""
    b = Battery(cycles_per_day=0.5)
    x = np.r_[np.ones(8, int), -np.ones(7, int), np.zeros(81, int)]
    sim = simulate_intent(x, b)
    c, d, s, k = as_arrays(sim)
    drawn = (d * DT / b.eta).sum()
    assert math.isclose(drawn, 0.5 * b.usable_mwh, abs_tol=1e-9)
    assert "cycle" in k[8:15] and "empty" not in k[8:15]
    # a second fill and sell earns nothing more: every sell is clipped by the cycle cap
    x2 = np.r_[x[:15], np.ones(8, int), -np.ones(7, int), np.zeros(66, int)]
    k2 = list(simulate_intent(x2, b)["clipped"])
    assert all(f == "cycle" for f in k2[23:30])


def test_two_cycles_allowed_third_clipped():
    b = Battery(cycles_per_day=2.0)
    one = np.r_[np.ones(8, int), -np.ones(7, int)]
    x = np.r_[one, one, one, np.zeros(N - 45, int)]
    sim = simulate_intent(x, b)
    d = sim["discharge_mw"].to_numpy(float)
    k = list(sim["clipped"])
    assert math.isclose((d * DT / b.eta).sum(), 2 * b.usable_mwh, abs_tol=1e-9)
    assert all(f == "cycle" for f in k[38:45]), k[30:45]


def test_buy_sell_buy_sell_hits_cycle_cap():
    b = Battery()
    x = np.resize(np.array([1, -1]), N)
    sim = simulate_intent(x, b)
    d = sim["discharge_mw"].to_numpy(float)
    assert (d * DT / b.eta).sum() <= b.usable_mwh + 1e-9
    assert "cycle" in set(sim["clipped"])


def test_exact_fill_battery_eps_edges():
    """Energy chosen so that exactly 8 full-power buys fill the band: no flag on the 8th (float
    noise must not trip it), the 9th is clipped to exactly 0 and flagged full."""
    eta = 0.88 ** 0.5
    E = 8 * eta * 1.0 * DT / 0.9
    b = Battery(energy_mwh=E)
    x = np.r_[np.ones(9, int), np.zeros(N - 9, int)]
    c, d, s, k = as_arrays(simulate_intent(x, b))
    assert k[:8] == [""] * 8, k[:9]
    assert np.allclose(c[:8], 1.0, atol=1e-12)
    assert c[8] == 0.0 and k[8] == "full"
    assert s[-1] <= b.soc_max * E + 1e-12
    # and the sells: exact empty in a whole number of blocks
    E2 = 6 * 1.0 * DT / (0.9 * eta)  # 6 full sells drain the band exactly
    b2 = Battery(energy_mwh=E2)
    x2 = np.r_[np.ones(10, int), -np.ones(7, int), np.zeros(N - 17, int)]
    c2, d2, s2, k2 = as_arrays(simulate_intent(x2, b2))
    assert k2[10:16] == [""] * 6, k2[10:17]
    assert d2[16] == 0.0 and k2[16] == "empty"


def test_rte_one_is_lossless():
    b = Battery(rte=1.0)
    x = np.r_[np.ones(8, int), -np.ones(8, int), np.zeros(N - 16, int)]
    c, d, s, k = as_arrays(simulate_intent(x, b))
    assert math.isclose(c.sum() * DT, d.sum() * DT, abs_tol=1e-9)
    assert math.isclose(s[-1], b.soc_start * b.energy_mwh, abs_tol=1e-9)


# ---------------------------------------------------------------- full_power_blocks
@pytest.mark.parametrize("b", BATTERIES, ids=bid)
def test_full_power_blocks_matches_simulation(b):
    """`buy` = blocks with any charge when painting buy from the start of the day until full;
    `sell` = blocks with any discharge when, after that fill, painting sell until nothing moves."""
    nb, ns = full_power_blocks(b)
    assert isinstance(nb, int) and isinstance(ns, int)
    fill = simulate_intent(np.ones(N, int), b)
    sim_buy = int((fill["charge_mw"] > 0).sum())
    assert nb == sim_buy, f"full_power_blocks buy={nb}, but buying moves energy in {sim_buy} blocks"
    k = min(sim_buy, N - 1)
    x = np.r_[np.ones(k, int), -np.ones(N - k, int)]
    sim_sell = int((simulate_intent(x, b)["discharge_mw"] > 0).sum())
    assert ns == sim_sell, f"full_power_blocks sell={ns}, but selling moves energy in {sim_sell} blocks ({bid(b)})"


# ---------------------------------------------------------------- presets
def _yesterdays(n=40):
    from api.main import _forecast_days, prices  # noqa: PLC0415  (data access only)
    p = prices()
    days = sorted(_forecast_days())
    rng = np.random.default_rng(3)
    pick = [days[i] for i in rng.choice(len(days), size=min(n, len(days)), replace=False)]
    return [(d, p.loc[d - pd.Timedelta(days=1)].to_numpy(float)) for d in pick if d - pd.Timedelta(days=1) in p.index]


def _valid_intent(x):
    a = np.asarray(x)
    return a.shape == (N,) and set(np.unique(a)).issubset({-1, 0, 1}) and np.issubdtype(a.dtype, np.integer)


def test_noon_rule_preset_valid():
    x = preset_noon_rule()
    assert _valid_intent(x)
    assert (x == 1).sum() > 0 and (x == -1).sum() > 0
    assert np.where(x == 1)[0].max() < np.where(x == -1)[0].min(), "noon rule must buy before it sells"


@pytest.mark.parametrize("b", [Battery(), Battery(power_mw=0.5, energy_mwh=8.0), Battery(power_mw=5, energy_mwh=0.5),
                               Battery(rte=0.6), Battery(cycles_per_day=0.5), Battery(power_mw=0.5, energy_mwh=6.0, rte=0.6)],
                         ids=bid)
def test_copy_yesterday_preset_valid_and_sane(b):
    for d, y in _yesterdays(25):
        x = preset_copy_yesterday(y, b)
        assert _valid_intent(x), f"{d.date()}: preset not 96 ints in -1/0/1"
        assert (x == 1).any() and (x == -1).any(), f"{d.date()}: preset must buy and sell"
        sim = simulate_intent(x, b)
        c, dd, s, k = as_arrays(sim)
        dead = [t for t in range(N) if x[t] != 0 and c[t] == 0 and dd[t] == 0]
        assert not dead, f"{d.date()} {bid(b)}: preset paints cells that move no energy: {dead}"


def test_copy_yesterday_default_is_8_buys_7_sells():
    for d, y in _yesterdays(30):
        x = preset_copy_yesterday(y, Battery())
        assert (x == 1).sum() == 8 and (x == -1).sum() == 7, f"{d.date()}: {(x == 1).sum()} buys, {(x == -1).sum()} sells"


# ---------------------------------------------------------------- money
def _day(dstr):
    from api.main import prices  # noqa: PLC0415
    return prices().loc[pd.Timestamp(dstr)].to_numpy(float)


@pytest.mark.parametrize("dstr", ["2026-11-29", "2026-12-02", "2026-06-11", "2024-04-01"])
def test_net_cash_path_sums_and_formula(dstr):
    a = _day(dstr)
    rng = np.random.default_rng(11)
    for b in BATTERIES[:8]:
        for sched in [simulate_intent(rand_intent(rng), b), optimise_day(a, b)]:
            cash = np.asarray(net_cash_path(sched, a, b), dtype=float)
            assert cash.shape == (N,)
            c = sched["charge_mw"].to_numpy(float)
            d = sched["discharge_mw"].to_numpy(float)
            np.testing.assert_allclose(cash, a * (d - c) * DT - b.deg_cost_rs_per_mwh * d * DT, atol=1e-6)
            assert math.isclose(cash.sum(), schedule_value(sched, a, b)["net_rs"], rel_tol=1e-9, abs_tol=1e-6)


def _hill_climb(a, b, x0, passes=4):
    x = x0.copy()
    best = schedule_value(simulate_intent(x, b), a, b)["net_rs"]
    for _ in range(passes):
        improved = False
        for t in range(N):
            for v in (-1, 0, 1):
                if v == x[t]:
                    continue
                old = x[t]
                x[t] = v
                val = schedule_value(simulate_intent(x, b), a, b)["net_rs"]
                if val > best + 1e-9:
                    best, improved = val, True
                else:
                    x[t] = old
        if not improved:
            break
    return best, x


@pytest.mark.parametrize("dstr", ["2026-11-29", "2026-12-02", "2025-05-20"])
def test_nobody_beats_perfect_hindsight(dstr):
    """300 random intents, the LP's own blocks, a price-ranked oracle and a hill-climb that
    optimises the intent directly against actual prices: none may exceed the perfect LP."""
    a = _day(dstr)
    rng = np.random.default_rng(99)
    for b in [Battery(), BATTERIES[3], Battery(power_mw=2, energy_mwh=4, rte=0.95, cycles_per_day=2)]:
        perfect = schedule_value(optimise_day(a, b), a, b)["net_rs"]
        vals = [schedule_value(simulate_intent(rand_intent(rng), b), a, b)["net_rs"] for _ in range(100)]
        lp = optimise_day(a, b)
        lp_intent = np.sign(np.round(lp["charge_mw"].to_numpy() - lp["discharge_mw"].to_numpy(), 9)).astype(int)
        lp_val = schedule_value(simulate_intent(lp_intent, b), a, b)["net_rs"]
        if b == Battery():
            # painting the LP's blocks at full power loses a little where the LP used part-power
            # blocks mid-sequence (29 Nov: 0.934); it must never mangle the plan badly
            assert lp_val >= 0.90 * perfect - 1e-6, f"LP's own blocks only reach {lp_val / perfect:.4f} of perfect"
        nb, ns = full_power_blocks(b)
        order = np.argsort(a)
        oracle = np.zeros(N, int)
        oracle[order[:nb]] = 1
        oracle[order[::-1][:ns]] = -1
        climb, _ = _hill_climb(a, b, lp_intent)
        for v in vals + [lp_val, schedule_value(simulate_intent(oracle, b), a, b)["net_rs"], climb]:
            assert v <= perfect + 1e-6, f"{dstr} {bid(b)}: an intent earned {v:.2f} > perfect {perfect:.2f}"


@pytest.mark.xfail(strict=False, reason="latent engine issue, not reachable through the API (soc_start is "
                   "always soc_min there): a half-full start lets the player sell free energy the LP must keep")
def test_half_full_start_cannot_beat_perfect():
    """Engine level only (the API always starts at soc_min): with a battery that starts half
    full, the simulator lets the player sell the free starting energy, while the perfect LP
    must end where it started. Nobody should beat perfect hindsight."""
    a = _day("2026-11-29")
    b = Battery(soc_start=0.5)
    perfect = schedule_value(optimise_day(a, b), a, b)["net_rs"]
    lp = optimise_day(a, b)
    x0 = np.sign(np.round(lp["charge_mw"].to_numpy() - lp["discharge_mw"].to_numpy(), 9)).astype(int)
    best, _ = _hill_climb(a, b, x0)
    assert best <= perfect + 1e-6, f"half-full start: intent earns {best:.2f} > perfect {perfect:.2f}"
