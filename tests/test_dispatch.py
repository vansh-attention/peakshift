import numpy as np

from peakshift.optimize.dispatch import DT, Battery, naive_schedule, optimise_day, schedule_value

B = Battery()


def duck_prices():
    """Synthetic duck curve: cheap midday, cap in the evening."""
    p = np.full(96, 4000.0)
    p[40:60] = 1500.0    # 10:00-15:00
    p[72:88] = 10000.0   # 18:00-22:00
    return p


def test_energy_balance_and_bounds():
    s = optimise_day(duck_prices(), B)
    e = B.soc_start * B.energy_mwh
    for c, d, soc in zip(s.charge_mw, s.discharge_mw, s.soc_mwh):
        e = e + B.eta * c * DT - d * DT / B.eta
        assert abs(e - soc) < 1e-4
        assert B.soc_min * B.energy_mwh - 1e-6 <= soc <= B.soc_max * B.energy_mwh + 1e-6
    assert abs(s.soc_mwh.iloc[-1] - B.soc_start * B.energy_mwh) < 1e-4


def test_no_simultaneous_charge_discharge():
    s = optimise_day(duck_prices(), B)
    assert (np.minimum(s.charge_mw, s.discharge_mw) < 1e-6).all()


def test_flat_prices_do_nothing():
    s = optimise_day(np.full(96, 5000.0), B)
    assert s.discharge_mw.sum() < 1e-6 and s.charge_mw.sum() < 1e-6


def test_buys_low_sells_high():
    s = optimise_day(duck_prices(), B)
    assert s.loc[40:59, "charge_mw"].sum() > 0
    assert s.loc[72:87, "discharge_mw"].sum() > 0
    assert schedule_value(s, duck_prices(), B)["net_rs"] > 0


def test_perfect_foresight_beats_naive():
    p = duck_prices()
    best = schedule_value(optimise_day(p, B), p, B)["net_rs"]
    naive = schedule_value(naive_schedule(B), p, B)["net_rs"]
    assert best >= naive - 1e-6


def test_cycle_limit():
    s = optimise_day(duck_prices(), B)
    assert s.discharge_mw.sum() * DT / B.eta <= B.cycles_per_day * B.usable_mwh + 1e-6
