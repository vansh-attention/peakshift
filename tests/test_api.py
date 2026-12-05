import math

from fastapi.testclient import TestClient

from api.main import app

c = TestClient(app)


def test_meta():
    m = c.get("/api/meta").json()
    assert m["n_days"] > 1000 and m["forecast_start"] <= m["forecast_end"]


def test_day_shapes_and_bounds():
    r = c.get("/api/day/2026-12-01").json()
    assert len(r["actual"]) == 96 and r["has_forecast"]
    b = r["battery"]
    for name, p in r["plans"].items():
        assert len(p["charge"]) == 96 and len(p["soc"]) == 96
        lo, hi = b["soc_min"] * b["energy_mwh"] - 1e-6, b["soc_max"] * b["energy_mwh"] + 1e-6
        assert all(lo <= s <= hi for s in p["soc"]), name
    perfect = r["plans"]["perfect"]["net_rs"]
    for name in ("forecast", "naive_rule", "yesterday"):
        assert r["plans"][name]["net_rs"] <= perfect + 1e-6


def test_day_matches_direct_call():
    import numpy as np
    from api.main import prices
    from peakshift.optimize.dispatch import Battery, optimise_day, schedule_value
    import pandas as pd
    a = prices().loc[pd.Timestamp("2026-12-01")].to_numpy()
    direct = schedule_value(optimise_day(a, Battery()), a, Battery())["net_rs"]
    r = c.get("/api/day/2026-12-01").json()
    assert math.isclose(r["plans"]["perfect"]["net_rs"], direct, rel_tol=1e-9)


def test_bigger_battery_earns_more():
    small = c.get("/api/day/2026-12-01?energy=2").json()["plans"]["perfect"]["net_rs"]
    big = c.get("/api/day/2026-12-01?energy=4&power=2").json()["plans"]["perfect"]["net_rs"]
    assert big > small


def test_unknown_day_404():
    assert c.get("/api/day/1999-01-01").status_code == 404


def test_finance_matches_module():
    from peakshift.finance import Project, evaluate
    r = c.post("/api/finance", json={"contracted_share": 0.5}).json()
    assert math.isclose(r["mixes"]["merchant"]["irr"], evaluate(Project(contracted_share=0.0))["irr"], rel_tol=1e-9)
    assert len(r["tornado"]) == 6
