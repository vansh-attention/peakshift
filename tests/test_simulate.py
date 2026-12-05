import math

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

B = Battery()
LO = B.soc_min * B.energy_mwh
HI = B.soc_max * B.energy_mwh
E0 = B.soc_start * B.energy_mwh
BUDGET = B.cycles_per_day * B.usable_mwh


def duck_prices():
    """Synthetic duck curve: cheap midday, cap in the evening (as in test_dispatch)."""
    p = np.full(96, 4000.0)
    p[40:60] = 1500.0    # 10:00-15:00
    p[72:88] = 10000.0   # 18:00-22:00
    return p


def random_intents(n, seed=11):
    rng = np.random.default_rng(seed)
    for _ in range(n):
        # vary the mix so some days are mostly idle and some are busy
        w = rng.dirichlet([1, 1, 1])
        yield rng.choice([-1, 0, 1], size=96, p=w)


def test_columns():
    s = simulate_intent(np.zeros(96, dtype=int), B)
    assert list(s.columns) == ["block", "intent", "charge_mw", "discharge_mw", "soc_mwh", "clipped"]
    assert len(s) == 96


def test_soc_bounds_and_recursion_random():
    for intent in random_intents(200):
        s = simulate_intent(intent, B)
        soc = E0
        for c, d, e in zip(s.charge_mw, s.discharge_mw, s.soc_mwh):
            soc = soc + B.eta * c * DT - d * DT / B.eta
            assert abs(soc - e) < 1e-9
            assert LO - 1e-9 <= e <= HI + 1e-9
            soc = e


def test_all_idle():
    s = simulate_intent(np.zeros(96, dtype=int), B)
    assert s.charge_mw.sum() == 0 and s.discharge_mw.sum() == 0
    assert (s.clipped == "").all()
    assert np.allclose(s.soc_mwh, E0)
    assert schedule_value(s, duck_prices(), B)["net_rs"] == 0
    assert leftover_mwh(s, B) == 0


def test_nine_buys_fill_then_clip_full():
    intent = np.zeros(96, dtype=int)
    intent[:9] = 1
    s = simulate_intent(intent, B)
    assert np.allclose(s.charge_mw[:7], B.power_mw)
    assert s.charge_mw[7] == pytest.approx(0.675, abs=0.01)  # partial 8th block
    assert s.clipped[7] == "full"
    assert s.charge_mw[8] == 0 and s.clipped[8] == "full"
    assert s.soc_mwh[8] == pytest.approx(HI, abs=1e-12)
    assert (s.clipped[:7] == "").all()


def test_sell_on_empty():
    intent = np.zeros(96, dtype=int)
    intent[10] = -1
    s = simulate_intent(intent, B)
    assert s.discharge_mw[10] == 0 and s.clipped[10] == "empty"
    assert s.soc_mwh[10] == pytest.approx(LO)


def test_second_cycle_is_clipped_by_cycle_cap():
    intent = np.zeros(96, dtype=int)
    intent[0:8] = 1
    intent[8:15] = -1
    intent[20:28] = 1
    intent[28:35] = -1
    s = simulate_intent(intent, B)
    assert s.discharge_mw[8:15].sum() > 0
    assert s.clipped[14] == "empty"           # 7th sell is partial: the battery runs dry
    assert (s.discharge_mw[28:35] == 0).all()
    assert (s.clipped[28:35] == "cycle").all()
    assert leftover_mwh(s, B) > 0
    assert leftover_mwh(s, B) == pytest.approx(HI - E0)


def test_cycle_cap_and_flows_match_intent_random():
    for intent in random_intents(200, seed=5):
        s = simulate_intent(intent, B)
        assert (s.discharge_mw * DT / B.eta).sum() <= BUDGET + 1e-9
        assert (s.charge_mw[intent != 1] == 0).all()
        assert (s.discharge_mw[intent != -1] == 0).all()
        assert (np.minimum(s.charge_mw, s.discharge_mw) == 0).all()
        assert (s.charge_mw <= B.power_mw + 1e-12).all() and (s.discharge_mw <= B.power_mw + 1e-12).all()
        assert (s.clipped[intent == 0] == "").all()
        assert set(s.clipped) <= {"", "full", "empty", "cycle"}


def test_painting_lp_blocks_reproduces_lp_value():
    p = duck_prices()
    lp = optimise_day(p, B)
    best = schedule_value(lp, p, B)["net_rs"]
    intent = np.where(lp.charge_mw > 1e-6, 1, np.where(lp.discharge_mw > 1e-6, -1, 0))
    got = schedule_value(simulate_intent(intent, B), p, B)["net_rs"]
    assert best > 0
    assert got >= 0.99 * best


def test_net_cash_path_sums_to_schedule_value():
    p = duck_prices()
    for intent in random_intents(20, seed=3):
        s = simulate_intent(intent, B)
        cash = net_cash_path(s, p, B)
        assert len(cash) == 96
        assert math.isclose(cash.sum(), schedule_value(s, p, B)["net_rs"], rel_tol=1e-9, abs_tol=1e-6)
    lp = optimise_day(p, B)
    assert math.isclose(net_cash_path(lp, p, B).sum(), schedule_value(lp, p, B)["net_rs"], rel_tol=1e-9)


def test_random_intents_never_beat_hindsight():
    rng = np.random.default_rng(42)
    p = duck_prices() + rng.normal(0, 300, 96)
    assert (p >= 0).all()
    best = schedule_value(optimise_day(p, B), p, B)["net_rs"]
    for intent in random_intents(300, seed=9):
        got = schedule_value(simulate_intent(intent, B), p, B)["net_rs"]
        assert got <= best + 1e-6


@pytest.mark.parametrize("bad", [
    np.zeros((2, 48), dtype=int),
    np.full(96, 2),
    np.full(96, 0.5),
    ["a"] * 96,
    np.full(96, np.nan),
])
def test_bad_input_raises(bad):
    with pytest.raises(ValueError):
        simulate_intent(bad, B)


def test_full_power_blocks():
    assert full_power_blocks(Battery()) == (8, 7)
    # exact division must not round up: 1 MWh usable at 100% efficiency and 1 MW = 4 blocks
    assert full_power_blocks(Battery(energy_mwh=1.0, soc_min=0.0, soc_max=1.0, soc_start=0.0, rte=1.0)) == (4, 4)


def test_preset_noon_rule():
    r = preset_noon_rule()
    assert len(r) == 96 and set(np.unique(r)) <= {-1, 0, 1}
    assert list(np.nonzero(r == 1)[0]) == list(range(48, 56))
    assert list(np.nonzero(r == -1)[0]) == list(range(72, 80))


def test_preset_copy_yesterday():
    y = duck_prices()
    r = preset_copy_yesterday(y, B)
    n_buy, n_sell = full_power_blocks(B)
    assert len(r) == 96 and set(np.unique(r)) <= {-1, 0, 1}
    buys, sells = np.nonzero(r == 1)[0], np.nonzero(r == -1)[0]
    assert len(buys) == n_buy and len(sells) == n_sell
    assert np.all(np.diff(buys) == 1) and np.all(np.diff(sells) == 1)  # contiguous windows
    assert sells.min() > buys.max()                                     # sell after buying
    assert y[buys].max() == 1500.0 and y[sells].min() == 10000.0
    assert schedule_value(simulate_intent(r, B), y, B)["net_rs"] > 0


def test_preset_copy_yesterday_late_cheap_window_still_sells():
    y = np.full(96, 5000.0)
    y[88:] = 1000.0  # cheapest window at the very end: no room to sell after it
    y[30:37] = 9000.0
    r = preset_copy_yesterday(y, B)
    assert (r == 1).sum() == 8 and (r == -1).sum() == 7
    assert set(np.nonzero(r == -1)[0]) == set(range(30, 37))
    assert np.nonzero(r == 1)[0].max() < 30          # it buys BEFORE it sells, so every cell moves energy
    sim = simulate_intent(r, B)
    assert ((sim["charge_mw"] > 0) | (sim["discharge_mw"] > 0)).sum() == 15


@pytest.mark.parametrize("bat", [
    Battery(cycles_per_day=0.5),                       # cycle cap: fewer sells, and no useless buys
    Battery(power_mw=0.5, energy_mwh=8.0),             # 62 buys + 55 sells would not fit in a day
    Battery(power_mw=0.5, energy_mwh=6.0, rte=0.6),
])
def test_preset_copy_yesterday_odd_batteries_paint_only_live_cells(bat):
    y = duck_prices()
    r = preset_copy_yesterday(y, bat)
    buys, sells = np.nonzero(r == 1)[0], np.nonzero(r == -1)[0]
    assert len(buys) and len(sells) and buys.max() < sells.min()
    sim = simulate_intent(r, bat)
    moved = (sim["charge_mw"] > 0) | (sim["discharge_mw"] > 0)
    assert moved[r != 0].all(), sim["clipped"][r != 0].tolist()


def test_full_power_blocks_respects_cycle_cap_and_day_length():
    assert full_power_blocks(Battery(cycles_per_day=0.5)) == (8, 4)
    nb, ns = full_power_blocks(Battery(power_mw=0.5, energy_mwh=8.0, rte=0.6, cycles_per_day=0.5))
    assert nb + ns <= 96


def test_fixed_rule_schedule_never_sells_what_it_did_not_store():
    from peakshift.optimize.dispatch import naive_schedule
    from peakshift.simulate import fixed_rule_schedule
    pd.testing.assert_frame_equal(fixed_rule_schedule(B), naive_schedule(B))  # default: unchanged
    for bat in (Battery(energy_mwh=5.0), Battery(energy_mwh=8.0), Battery(power_mw=0.5, energy_mwh=3.0)):
        s = fixed_rule_schedule(bat)
        stored = s["charge_mw"].sum() * 0.25 * bat.eta
        drawn = s["discharge_mw"].sum() * 0.25 / bat.eta
        assert drawn <= stored + 1e-9 and stored <= bat.usable_mwh + 1e-9
