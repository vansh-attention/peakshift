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


# ---------- game + simulate ----------
import numpy as np
import pandas as pd
import pytest

GAME_DAY = "2026-11-29"


def _keys(x):
    """Every dict key anywhere in a JSON value."""
    if isinstance(x, dict):
        for k, v in x.items():
            yield k
            yield from _keys(v)
    elif isinstance(x, list):
        for v in x:
            yield from _keys(v)


@pytest.fixture(scope="module")
def game_day():
    r = c.get(f"/api/game/{GAME_DAY}")
    assert r.status_code == 200
    return r.json()


@pytest.fixture(scope="module")
def sim_copy(game_day):
    r = c.post("/api/simulate", json={"date": GAME_DAY, "intent": game_day["presets"]["copy_yesterday"]})
    assert r.status_code == 200
    return r.json()


def test_meta_featured_days():
    m = c.get("/api/meta").json()
    for k in ("demo_day", "story_day"):
        assert m["forecast_start"] <= m[k] <= m["forecast_end"]
    import os
    if not os.environ.get("PEAKSHIFT_DEMO_DAY"):
        assert m["demo_day"] == "2026-11-29"
    if not os.environ.get("PEAKSHIFT_STORY_DAY"):
        assert m["story_day"] == "2026-12-02"


def test_game_hides_actual(game_day):
    assert "actual" not in set(_keys(game_day))
    assert "y" not in set(_keys(game_day))


def test_game_shape(game_day):
    from api.main import prices
    g = game_day
    assert g["date"] == GAME_DAY and g["weekday"] == "Sunday" and g["yesterday_date"] == "2026-11-28"
    assert len(g["time"]) == 96 and len(g["yesterday"]) == 96
    prev = prices().loc[pd.Timestamp("2026-11-28")].to_numpy()
    assert np.allclose(g["yesterday"], prev)
    assert g["yesterday"] == c.get(f"/api/day/{GAME_DAY}").json()["naive1"]
    for k in ("p10", "p50", "p90"):
        assert len(g["forecast"][k]) == 96
    assert g["cap"] == 10000
    assert g["full_power_blocks"] == {"buy": 8, "sell": 7}
    for name in ("copy_yesterday", "noon_rule"):
        p = g["presets"][name]
        assert len(p) == 96 and set(p) <= {-1, 0, 1}
    r = g["range"]
    assert r["start"] == "2024-04-01" and r["end"] >= "2026-12-03" and all(d > r["end"] for d in r["open"])
    lr = g["longrun"]
    for k in ("n_days", "period", "peakshift", "peakshift_ci", "yesterday_lp", "fixed_rule", "copy_yesterday",
              "noon_rule", "copier_wins_share", "copier_win_avg_rs", "peakshift_win_avg_rs", "p10_capture"):
        assert k in lr, k
    assert lr["n_days"] == 977 and set(lr["p10_capture"]) == {"peakshift", "copy_yesterday"}
    assert 0 < lr["copy_yesterday"] < lr["peakshift"] <= 1


def test_game_longrun_only_for_default_battery():
    assert c.get(f"/api/game/{GAME_DAY}?energy=4").json()["longrun"] is None


def test_simulate_matches_engine(sim_copy, game_day):
    from api.main import prices
    from peakshift.optimize.dispatch import Battery, schedule_value
    from peakshift.simulate import simulate_intent
    s = sim_copy
    a = prices().loc[pd.Timestamp(GAME_DAY)].to_numpy()
    direct = schedule_value(simulate_intent(game_day["presets"]["copy_yesterday"], Battery()), a, Battery())["net_rs"]
    you = s["plans"]["you"]
    assert math.isclose(you["net_rs"], direct, rel_tol=1e-9)
    assert len(s["time"]) == 96 and len(s["actual"]) == 96 and len(s["yesterday"]) == 96
    assert set(s["plans"]) == {"you", "scenario", "perfect", "naive_rule"}
    for k in ("intent", "charge", "discharge", "soc", "clipped", "cash", "cum"):
        assert len(you[k]) == 96, k
    assert you["n_clipped"] == sum(1 for x in you["clipped"] if x)
    perfect = s["plans"]["perfect"]["net_rs"]
    for name, p in s["plans"].items():
        for k in ("charge", "discharge", "soc", "cash", "cum"):
            assert len(p[k]) == 96, (name, k)
        assert math.isclose(p["cum"][-1], p["net_rs"], rel_tol=1e-9, abs_tol=1e-6), name
        assert math.isclose(p["capture"], p["net_rs"] / perfect, rel_tol=1e-12), name
        assert p["net_rs"] <= perfect + 1e-6, name


def test_simulate_scenario_equals_day(sim_copy):
    d = c.get(f"/api/day/{GAME_DAY}").json()
    assert math.isclose(sim_copy["plans"]["scenario"]["net_rs"], d["plans"]["scenario"]["net_rs"], rel_tol=1e-12)
    assert math.isclose(sim_copy["plans"]["perfect"]["net_rs"], d["plans"]["perfect"]["net_rs"], rel_tol=1e-12)
    assert sim_copy["actual"] == d["actual"]


def test_simulate_result(sim_copy):
    r = sim_copy["result"]
    p = sim_copy["plans"]
    assert math.isclose(r["vs_scenario_rs"], p["you"]["net_rs"] - p["scenario"]["net_rs"], rel_tol=1e-12)
    assert math.isclose(r["tie_band_rs"], 0.005 * p["perfect"]["net_rs"], rel_tol=1e-12)
    expect = "tie" if abs(r["vs_scenario_rs"]) <= r["tie_band_rs"] else ("win" if r["vs_scenario_rs"] > 0 else "loss")
    assert r["outcome"] == expect


def test_simulate_all_idle():
    s = c.post("/api/simulate", json={"date": GAME_DAY, "intent": [0] * 96}).json()
    you = s["plans"]["you"]
    assert you["net_rs"] == 0 and you["n_clipped"] == 0 and you["leftover_mwh"] == 0
    assert s["result"]["outcome"] == "loss"


@pytest.mark.parametrize("body", [
    {"date": GAME_DAY, "intent": [0] * 95},
    {"date": GAME_DAY, "intent": [0] * 97},
    {"date": GAME_DAY, "intent": [2] + [0] * 95},
    {"date": GAME_DAY, "intent": [0.5] + [0] * 95},
    {"date": GAME_DAY, "intent": [1.0] + [0] * 95},
    {"date": GAME_DAY, "intent": ["a"] + [0] * 95},
    {"date": GAME_DAY, "intent": "buy"},
    {"date": GAME_DAY},
    {"date": "2026-13-01", "intent": [0] * 96},
    {"date": GAME_DAY, "intent": [0] * 96, "extra": 1},
    {"date": GAME_DAY, "intent": [0] * 96, "energy": -1},
])
def test_simulate_422(body):
    assert c.post("/api/simulate", json=body).status_code == 422


@pytest.mark.parametrize("date", ["1999-01-01", "2023-01-01"])
def test_game_and_simulate_404(date):
    g = c.get(f"/api/game/{date}")
    s = c.post("/api/simulate", json={"date": date, "intent": [0] * 96})
    assert g.status_code == 404 and s.status_code == 404
    assert "detail" in g.json() and "detail" in s.json()
    if date == "2023-01-01":  # prices exist but no forecast: the message names the valid range
        end = c.get(f"/api/game/{GAME_DAY}").json()["range"]["end"]
        assert "2024-04-01" in g.json()["detail"] and end in g.json()["detail"]


def test_day_has_cash_and_cum():
    d = c.get("/api/day/2026-12-01").json()
    for name, p in d["plans"].items():
        assert len(p["cash"]) == 96 and math.isclose(p["cum"][-1], p["net_rs"], rel_tol=1e-9, abs_tol=1e-6), name


# ---------- static safety net ----------
from api.main import DIST

needs_dist = pytest.mark.skipif(not (DIST / "index.html").exists(), reason="web/dist not built")


@needs_dist
def test_unknown_api_path_is_json_404():
    r = c.get("/api/xyz")
    assert r.status_code == 404 and r.json() == {"detail": "Not found"}
    assert c.get("/api/game").status_code == 404


@needs_dist
def test_index_no_cache():
    for path in ("/", "/index.html", "/plan"):
        r = c.get(path)
        assert r.status_code == 200 and "text/html" in r.headers["content-type"]
        assert r.headers.get("cache-control") == "no-cache"


@needs_dist
def test_path_outside_dist_refused():
    for path in ("/%2e%2e/requirements.txt", "/..%2frequirements.txt", "/%2e%2e/%2e%2e/api/main.py"):
        r = c.get(path)
        assert r.status_code == 404, path
        assert "fastapi" not in r.text
