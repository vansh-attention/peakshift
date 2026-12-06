"""Adversarial tests for /api/game, /api/simulate, /api/meta and the static-site safety net.

Written from the shared API contract. Every check that compares numbers recomputes them from
the response itself or from another endpoint, so a test fails only when the contract breaks.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import math
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app

ROOT = Path(__file__).resolve().parents[1]
c = TestClient(app)
cx = TestClient(app, raise_server_exceptions=False)  # sees a 500 as a response, not an exception

N = 96
DEMO, STORY = "2026-11-29", "2026-12-02"
DT = 0.25
GAME_KEYS = {"date", "weekday", "settled", "clears_at", "yesterday_date", "time", "yesterday", "cap", "forecast", "battery",
             "full_power_blocks", "presets", "range", "longrun"}
BATTERY_KEYS = {"power_mw", "energy_mwh", "rte", "soc_min", "soc_max", "soc_start", "cycles_per_day",
                "deg_cost_rs_per_mwh"}
LONGRUN_KEYS = {"n_days", "period", "peakshift", "peakshift_ci", "yesterday_lp", "fixed_rule", "copy_yesterday",
                "noon_rule", "copier_wins_share", "copier_win_avg_rs", "peakshift_win_avg_rs", "p10_capture"}
SIM_KEYS = {"date", "weekday", "battery", "time", "actual", "yesterday", "plans", "result"}
PLAN_KEYS = {"charge", "discharge", "soc", "cash", "cum", "gross_rs", "wear_rs", "net_rs", "mwh_discharged", "capture"}
YOU_KEYS = PLAN_KEYS | {"intent", "clipped", "leftover_mwh", "n_clipped"}
BATTERY_QS = [
    {},
    {"power": 0.5, "energy": 8, "rte": 0.6, "cycles": 0.5, "wear": 0},
    {"power": 5, "energy": 0.5, "rte": 1.0, "cycles": 2, "wear": 1500},
    {"power": 2, "energy": 4, "rte": 0.75, "cycles": 1.5, "wear": 250},
    {"power": 1.3, "energy": 2.9, "rte": 0.92, "cycles": 0.8, "wear": 700},
]


def qs(b: dict) -> str:
    return ("?" + "&".join(f"{k}={v}" for k, v in b.items())) if b else ""


def num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def arr96(x, kind=float) -> bool:
    if not isinstance(x, list) or len(x) != N:
        return False
    if kind is int:
        return all(isinstance(v, int) and not isinstance(v, bool) for v in x)
    return all(num(v) for v in x)


def all_keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from all_keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from all_keys(v)


def all_lists(obj):
    if isinstance(obj, dict):
        for v in obj.values():
            yield from all_lists(v)
    elif isinstance(obj, list):
        yield obj
        for v in obj:
            yield from all_lists(v)


def meta():
    return c.get("/api/meta").json()


def game(date=DEMO, b=None):
    r = c.get(f"/api/game/{date}{qs(b or {})}")
    assert r.status_code == 200, (date, b, r.status_code, r.text[:300])
    return r.json()


def simulate(date, intent, b=None):
    body = {"date": date, "intent": [int(v) for v in intent], **(b or {})}
    r = c.post("/api/simulate", json=body)
    assert r.status_code == 200, (date, b, r.status_code, r.text[:300])
    return r.json()


def rand_intent(rng, density=None):
    density = rng.uniform(0.05, 0.9) if density is None else density
    active = rng.random(N) < density
    return np.where(active, rng.choice([-1, 1], size=N), 0).astype(int).tolist()


# ================================================================ /api/meta
def test_meta_demo_and_story_days_valid():
    m = meta()
    for k in ("demo_day", "story_day"):
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", m[k]), (k, m[k])
        assert m["forecast_start"] <= m[k] <= m["forecast_end"], (k, m[k])
        assert c.get(f"/api/game/{m[k]}").status_code == 200, f"{k}={m[k]} is not a playable game day"
    if not os.environ.get("PEAKSHIFT_DEMO_DAY"):
        assert m["demo_day"] == DEMO
    if not os.environ.get("PEAKSHIFT_STORY_DAY"):
        assert m["story_day"] == STORY


_ENV_SCRIPT = r"""
import importlib, json, os, sys, warnings
warnings.filterwarnings("ignore")
from fastapi.testclient import TestClient
import api.main as m
cases = json.loads(sys.argv[1])
out = []
for var, val, warm in cases:
    for v in ("PEAKSHIFT_DEMO_DAY", "PEAKSHIFT_STORY_DAY"):
        os.environ.pop(v, None)
    if val is not None:
        os.environ[var] = val
    try:
        m = importlib.reload(m)
        if warm:
            with TestClient(m.app) as tc:          # runs the startup warm-up too
                meta = tc.get("/api/meta").json()
        else:
            tc = TestClient(m.app)
            meta = tc.get("/api/meta").json()
        g1 = tc.get("/api/game/" + meta["demo_day"]).status_code
        g2 = tc.get("/api/game/" + meta["story_day"]).status_code
        out.append({"var": var, "val": val, "demo": meta["demo_day"], "story": meta["story_day"],
                    "fs": meta["forecast_start"], "fe": meta["forecast_end"], "g1": g1, "g2": g2})
    except Exception as e:  # an import-time crash is a failure we want to see
        out.append({"var": var, "val": val, "error": repr(e)})
print("RESULT" + json.dumps(out))
"""

_ENV_CASES = [
    # (variable, value, run startup warm-up, expected demo/story day or None = must fall back to the default)
    ("PEAKSHIFT_DEMO_DAY", None, False, DEMO),
    ("PEAKSHIFT_DEMO_DAY", "2026-06-11", True, "2026-06-11"),
    ("PEAKSHIFT_DEMO_DAY", "2024-04-01", False, "2024-04-01"),
    ("PEAKSHIFT_DEMO_DAY", "2026-12-03", False, "2026-12-03"),
    ("PEAKSHIFT_DEMO_DAY", "garbage", True, None),
    ("PEAKSHIFT_DEMO_DAY", "", False, None),
    ("PEAKSHIFT_DEMO_DAY", "   ", False, None),
    ("PEAKSHIFT_DEMO_DAY", "2019-01-01", False, None),   # no prices
    ("PEAKSHIFT_DEMO_DAY", "2023-06-15", False, None),   # prices but no forecast
    ("PEAKSHIFT_DEMO_DAY", "2029-12-04", False, None),   # after the data
    ("PEAKSHIFT_DEMO_DAY", "2030-01-01", False, None),
    ("PEAKSHIFT_DEMO_DAY", "NaT", False, None),
    ("PEAKSHIFT_DEMO_DAY", "-1", False, None),
    ("PEAKSHIFT_DEMO_DAY", "2026-02-30", False, None),
    ("PEAKSHIFT_DEMO_DAY", " 2026-06-11 ", False, "either"),
    ("PEAKSHIFT_DEMO_DAY", "2026-06-11T15:00", False, "either"),
    ("PEAKSHIFT_STORY_DAY", "2026-06-11", False, "2026-06-11"),
    ("PEAKSHIFT_STORY_DAY", "garbage", False, None),
    ("PEAKSHIFT_STORY_DAY", "2023-06-15", False, None),
]


def test_env_overrides_validated_and_fall_back():
    env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(ROOT / "src"), str(ROOT)]), "PYTHONIOENCODING": "utf-8"}
    env.pop("PEAKSHIFT_DEMO_DAY", None)
    env.pop("PEAKSHIFT_STORY_DAY", None)
    cases = [[v, val, warm] for v, val, warm, _ in _ENV_CASES]
    r = subprocess.run([sys.executable, "-c", _ENV_SCRIPT, json.dumps(cases)], cwd=ROOT, env=env,
                       capture_output=True, text=True, timeout=300)
    line = next((ln for ln in r.stdout.splitlines() if ln.startswith("RESULT")), None)
    assert line, f"subprocess failed: {r.stderr[-2000:]}"
    results = json.loads(line[len("RESULT"):])
    problems = []
    for (var, val, _, want), res in zip(_ENV_CASES, results):
        tag = f"{var}={val!r}"
        if "error" in res:
            problems.append(f"{tag}: crashed {res['error']}")
            continue
        got = res["demo"] if var == "PEAKSHIFT_DEMO_DAY" else res["story"]
        other = res["story"] if var == "PEAKSHIFT_DEMO_DAY" else res["demo"]
        default = DEMO if var == "PEAKSHIFT_DEMO_DAY" else STORY
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", got):
            problems.append(f"{tag}: day {got!r} is not a clean ISO date")
        elif not (res["fs"] <= got <= res["fe"]):
            problems.append(f"{tag}: day {got} outside forecast range")
        if want is None and got != default:
            problems.append(f"{tag}: expected fallback {default}, got {got}")
        elif want not in (None, "either") and got != want:
            problems.append(f"{tag}: expected {want}, got {got}")
        if other != (STORY if var == "PEAKSHIFT_DEMO_DAY" else DEMO):
            problems.append(f"{tag}: the other day changed to {other}")
        if res["g1"] != 200 or res["g2"] != 200:
            problems.append(f"{tag}: /api/game for demo/story day returned {res['g1']}/{res['g2']}")
    assert not problems, "\n".join(problems)


# ================================================================ /api/game: contract shape
@pytest.mark.parametrize("b", BATTERY_QS, ids=lambda b: qs(b) or "default")
@pytest.mark.parametrize("date", [DEMO, STORY, "2026-06-11", "2024-04-01", "2026-12-03"])
def test_game_contract_shape(date, b):
    g = game(date, b)
    assert set(g) == GAME_KEYS, f"keys differ: extra {set(g) - GAME_KEYS}, missing {GAME_KEYS - set(g)}"
    assert g["date"] == date
    d = dt.date.fromisoformat(date)
    assert g["weekday"] == d.strftime("%A")
    assert g["yesterday_date"] == (d - dt.timedelta(days=1)).isoformat()
    assert g["time"] == [f"{t // 4:02d}:{(t % 4) * 15:02d}" for t in range(N)]
    assert arr96(g["yesterday"]), "yesterday must be 96 finite numbers"
    assert num(g["cap"]) and g["cap"] > 0
    assert set(g["forecast"]) == {"p10", "p50", "p90"}
    for k in ("p10", "p50", "p90"):
        assert arr96(g["forecast"][k]), k
    assert set(g["battery"]) == BATTERY_KEYS
    bat = g["battery"]
    for k, field in (("power", "power_mw"), ("energy", "energy_mwh"), ("rte", "rte"), ("cycles", "cycles_per_day"),
                     ("wear", "deg_cost_rs_per_mwh")):
        if k in b:
            assert math.isclose(bat[field], float(b[k])), (k, bat[field])
    fpb = g["full_power_blocks"]
    assert set(fpb) == {"buy", "sell"} and all(isinstance(fpb[k], int) and fpb[k] >= 1 for k in fpb)
    assert set(g["presets"]) == {"copy_yesterday", "noon_rule"}
    for k, p in g["presets"].items():
        assert arr96(p, int) and set(p) <= {-1, 0, 1}, k
    assert set(g["range"]) == {"start", "end", "open"}
    assert g["range"]["start"] <= date <= g["range"]["end"]
    if b:
        assert g["longrun"] is None, "longrun must be null for a non-default battery"
    else:
        assert isinstance(g["longrun"], dict)


def test_game_default_numbers():
    g = game(DEMO)
    assert g["full_power_blocks"] == {"buy": 8, "sell": 7}
    assert g["cap"] == 10000
    assert g["weekday"] == "Sunday" and g["yesterday_date"] == "2026-11-28"


def test_longrun_null_unless_default_battery_and_explicit_default_counts():
    assert game(DEMO)["longrun"] is not None
    assert game(DEMO, {"power": 1.0, "energy": 2.0, "rte": 0.88, "cycles": 1.0, "wear": 500.0})["longrun"] is not None
    for b in ({"power": 1.01}, {"energy": 2.5}, {"rte": 0.9}, {"cycles": 1.1}, {"wear": 501}):
        assert game(DEMO, b)["longrun"] is None, b


# ================================================================ no actual before Run
@pytest.mark.parametrize("b", BATTERY_QS[:3], ids=lambda b: qs(b) or "default")
@pytest.mark.parametrize("date", [DEMO, STORY, "2026-06-11", "2025-01-15", "2024-04-01", "2026-12-03"])
def test_game_never_leaks_actual(date, b):
    raw = c.get(f"/api/game/{date}{qs(b)}")
    g = raw.json()
    keys = {str(k).lower() for k in all_keys(g)}
    assert "actual" not in keys, "the game payload must not carry an 'actual' key anywhere"
    assert not any("actual" in k for k in keys), [k for k in keys if "actual" in k]
    assert '"actual"' not in raw.text
    # value-level leak: no 96-long series in the payload may equal the day's actual prices
    actual = c.get(f"/api/day/{date}").json()["actual"]
    for lst in all_lists(g):
        if len(lst) == N and all(num(v) for v in lst):
            assert not np.allclose(lst, actual, atol=1e-6), "a 96-value series equals the actual prices"
    # nor may anything outcome-like ride along
    assert not ({"plans", "perfect", "scenario", "result", "outcome"} & keys), keys & {"plans", "perfect", "scenario", "result"}


def test_game_yesterday_and_forecast_match_day_endpoint():
    for date in (DEMO, STORY, "2025-03-03", "2024-04-01"):
        g = game(date)
        d = c.get(f"/api/day/{date}").json()
        np.testing.assert_allclose(g["yesterday"], d["naive1"], atol=1e-9)
        prev = c.get(f"/api/day/{g['yesterday_date']}").json()["actual"]
        np.testing.assert_allclose(g["yesterday"], prev, atol=1e-9, err_msg="yesterday != actual prices of date-1")
        for k in ("p10", "p50", "p90"):
            np.testing.assert_allclose(g["forecast"][k], d[k], atol=1e-9, err_msg=k)


def test_game_full_power_blocks_follow_engine():
    from peakshift.optimize.dispatch import Battery
    from peakshift.simulate import full_power_blocks
    for b in BATTERY_QS:
        g = game(DEMO, b)
        bat = Battery(**{k: v for k, v in g["battery"].items()})
        assert tuple(g["full_power_blocks"].values()) == full_power_blocks(bat)


def test_game_range_edges():
    g = game(DEMO)
    s, e = g["range"]["start"], g["range"]["end"]
    m = meta()
    assert m["forecast_start"] <= s <= e <= m["forecast_end"]
    assert c.get(f"/api/game/{s}").status_code == 200
    assert c.get(f"/api/game/{e}").status_code == 200
    before = (dt.date.fromisoformat(s) - dt.timedelta(days=1)).isoformat()
    r = c.get(f"/api/game/{before}")
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/json")
    if before >= m["data_start"]:  # it has prices but no forecast: the message must name the range
        assert s in r.json()["detail"] and e in r.json()["detail"], r.json()
    last = g["range"]["open"][-1] if g["range"]["open"] else e  # open days are playable too (planned, not scored)
    after = (dt.date.fromisoformat(last) + dt.timedelta(days=1)).isoformat()
    assert cx.get(f"/api/game/{after}").status_code == 404


def test_game_404_for_prices_without_forecast_names_range():
    g = game(DEMO)
    for date in ("2023-06-15", "2022-04-01", "2024-03-31"):
        r = c.get(f"/api/game/{date}")
        assert r.status_code == 404, (date, r.status_code)
        detail = r.json()["detail"]
        assert g["range"]["start"] in detail and g["range"]["end"] in detail, detail


@pytest.mark.parametrize("date", ["2030-01-01", "2029-12-04", "1999-12-31", "0001-01-01", "9999-12-31"])
def test_game_404_no_prices(date):
    r = cx.get(f"/api/game/{date}")
    assert r.status_code == 404 and "detail" in r.json(), (r.status_code, r.text[:200])


@pytest.mark.parametrize("date", ["-1", "-5", "NaT", "nan", "None", "2026-02-30", "2026-13-01", "abc",
                                  "..%2f..%2fapi%2fmain.py", "%00", "1" * 400, "99999-01-01",
                                  "2026-11-29;DROP", "' OR 1=1 --"])
def test_game_bad_dates_never_500(date):
    r = cx.get(f"/api/game/{date}")
    assert r.status_code in (400, 404, 422), f"/api/game/{date} -> {r.status_code} {r.text[:200]}"
    assert r.headers["content-type"].startswith("application/json")
    assert "def " not in r.text and "import " not in r.text


@pytest.mark.parametrize("q", ["power=0", "power=-1", "power=50.01", "energy=0", "energy=200.5", "rte=0.5", "rte=1.01",
                               "cycles=0", "cycles=3.01", "wear=-0.01", "wear=5000.01", "power=abc", "power=nan",
                               "energy=inf", "rte=nan", "wear=-inf"])
def test_game_battery_query_validation(q):
    r = cx.get(f"/api/game/{DEMO}?{q}")
    assert r.status_code == 422, (q, r.status_code, r.text[:200])


# ================================================================ /api/game: longrun
def test_longrun_shape_and_sources():
    lr = game(DEMO)["longrun"]
    assert set(lr) == LONGRUN_KEYS, f"extra {set(lr) - LONGRUN_KEYS}, missing {LONGRUN_KEYS - set(lr)}"
    assert isinstance(lr["n_days"], int) and lr["n_days"] > 900
    rng = game(DEMO)["range"]
    # The long run is the backtest; the game range can run past it onto days added by refresh_live.py.
    assert lr["period"][0] == rng["start"] and lr["period"][0] < lr["period"][1] <= rng["end"]
    for k in ("peakshift", "yesterday_lp", "fixed_rule", "copy_yesterday", "noon_rule"):
        assert num(lr[k]) and 0 < lr[k] <= 1, (k, lr[k])
    lo, hi = lr["peakshift_ci"]
    assert lo <= lr["peakshift"] <= hi
    assert 0 <= lr["copier_wins_share"] <= 1
    assert lr["copier_win_avg_rs"] > 0 and lr["peakshift_win_avg_rs"] > 0
    assert set(lr["p10_capture"]) == {"peakshift", "copy_yesterday"}
    for v in lr["p10_capture"].values():
        assert num(v) and v <= 1
    pr = c.get("/api/proof").json()
    st = pr["strategies"]
    assert math.isclose(lr["peakshift"], st["scenario"]["capture"], rel_tol=1e-9)
    assert math.isclose(lr["yesterday_lp"], st["forecast_naive1"]["capture"], rel_tol=1e-9)
    assert math.isclose(lr["fixed_rule"], st["naive_rule"]["capture"], rel_tol=1e-9)
    assert lr["peakshift"] > lr["copy_yesterday"] > lr["noon_rule"]


_REPLAY = {}


def _replay_all_days():
    """Replay every game day through the public API (GET /api/game, then POST /api/simulate with
    the copy_yesterday and noon_rule presets). Cached: two tests share one replay."""
    if _REPLAY:
        return _REPLAY
    g0 = game(DEMO)
    lr, rng = g0["longrun"], g0["range"]
    start, end = dt.date.fromisoformat(rng["start"]), dt.date.fromisoformat(rng["end"])
    copy_net, noon_net, scen_net, perf_net, bad = [], [], [], [], []
    d = start
    while d <= end:
        ds = d.isoformat()
        r = cx.get(f"/api/game/{ds}")
        if r.status_code == 404:
            d += dt.timedelta(days=1)
            continue
        if r.status_code != 200:
            bad.append((ds, "game", r.status_code))
            d += dt.timedelta(days=1)
            continue
        g = r.json()
        if not (arr96(g["yesterday"]) and all(arr96(g["forecast"][k]) for k in ("p10", "p50", "p90"))):
            bad.append((ds, "game has null/non-finite values"))
        s1 = cx.post("/api/simulate", json={"date": ds, "intent": g["presets"]["copy_yesterday"]})
        s2 = cx.post("/api/simulate", json={"date": ds, "intent": g["presets"]["noon_rule"]})
        if s1.status_code != 200 or s2.status_code != 200:
            bad.append((ds, "simulate", s1.status_code, s2.status_code))
        elif lr["period"][0] <= ds <= lr["period"][1]:  # the long run covers the backtest; later days only play
            j1, j2 = s1.json(), s2.json()
            copy_net.append(j1["plans"]["you"]["net_rs"])
            noon_net.append(j2["plans"]["you"]["net_rs"])
            scen_net.append(j1["plans"]["scenario"]["net_rs"])
            perf_net.append(j1["plans"]["perfect"]["net_rs"])
        d += dt.timedelta(days=1)
    _REPLAY.update(lr=lr, bad=bad, copy=np.asarray(copy_net), noon=np.asarray(noon_net),
                   scen=np.asarray(scen_net), perf=np.asarray(perf_net))
    return _REPLAY


def _close(problems, name, got, want, tol):
    if not math.isclose(got, want, rel_tol=tol, abs_tol=tol):
        problems.append(f"{name}: longrun says {want:.6g}, live API replay gives {got:.6g}")


def test_every_game_day_plays_and_longrun_ratios_match_replay():
    """Every day in range returns clean data, and the long-run capture ratios equal a replay of
    the live endpoints."""
    R = _replay_all_days()
    assert not R["bad"], R["bad"][:10]
    lr = R["lr"]
    assert len(R["copy"]) == lr["n_days"]
    total = R["perf"].sum()
    problems = []
    _close(problems, "copy_yesterday", R["copy"].sum() / total, lr["copy_yesterday"], 1e-6)
    _close(problems, "noon_rule", R["noon"].sum() / total, lr["noon_rule"], 1e-6)
    _close(problems, "peakshift (live scenario/perfect vs proof.json)", R["scen"].sum() / total, lr["peakshift"], 1e-4)
    pos = R["perf"] > 0
    _close(problems, "p10 peakshift", np.percentile(R["scen"][pos] / R["perf"][pos], 10), lr["p10_capture"]["peakshift"], 1e-4)
    _close(problems, "p10 copy", np.percentile(R["copy"][pos] / R["perf"][pos], 10), lr["p10_capture"]["copy_yesterday"], 1e-4)
    assert not problems, "\n".join(problems)


def test_longrun_daily_win_stats_match_replay():
    """copier_wins_share and the two average margins must equal what the live game would score
    day by day (copy_yesterday preset vs plans.scenario)."""
    R = _replay_all_days()
    lr = R["lr"]
    copy, scen = R["copy"], R["scen"]
    wins, losses = copy > scen, scen > copy
    problems = []
    _close(problems, "copier_wins_share", wins.mean(), lr["copier_wins_share"], 1e-6)
    _close(problems, "copier_win_avg_rs", (copy - scen)[wins].mean(), lr["copier_win_avg_rs"], 1e-4)
    _close(problems, "peakshift_win_avg_rs", (scen - copy)[losses].mean(), lr["peakshift_win_avg_rs"], 1e-4)
    assert not problems, "\n".join(problems)


# ================================================================ /api/simulate: shape and arithmetic
def check_plan_arithmetic(name, p, actual, bat, soc_bounds=True):
    wear = bat["deg_cost_rs_per_mwh"]
    ch, dis = np.asarray(p["charge"]), np.asarray(p["discharge"])
    a = np.asarray(actual)
    cash = a * (dis - ch) * DT - wear * dis * DT
    np.testing.assert_allclose(p["cash"], cash, atol=1e-6, err_msg=f"{name}.cash formula")
    np.testing.assert_allclose(p["cum"], np.cumsum(p["cash"]), atol=1e-6, err_msg=f"{name}.cum is not the running sum")
    assert math.isclose(p["cum"][-1], p["net_rs"], abs_tol=1e-6), f"{name}: cum[95] {p['cum'][-1]} != net_rs {p['net_rs']}"
    assert math.isclose(p["gross_rs"], float((a * (dis - ch) * DT).sum()), abs_tol=1e-6), name
    assert math.isclose(p["wear_rs"], wear * dis.sum() * DT, abs_tol=1e-6), name
    assert math.isclose(p["net_rs"], p["gross_rs"] - p["wear_rs"], abs_tol=1e-6), name
    assert math.isclose(p["mwh_discharged"], dis.sum() * DT, abs_tol=1e-9), name
    E = bat["energy_mwh"]
    lo, hi = bat["soc_min"] * E - 1e-6, bat["soc_max"] * E + 1e-6
    if soc_bounds:
        assert all(lo <= s <= hi for s in p["soc"]), f"{name}: SoC out of bounds"
    assert all(0 <= v <= bat["power_mw"] + 1e-6 for v in p["charge"] + p["discharge"]), f"{name}: flow out of [0, P]"


def check_sim_response(s, date, intent, bq):
    assert set(s) == SIM_KEYS, f"extra {set(s) - SIM_KEYS}, missing {SIM_KEYS - set(s)}"
    assert s["date"] == date and s["weekday"] == dt.date.fromisoformat(date).strftime("%A")
    assert set(s["battery"]) == BATTERY_KEYS
    assert s["time"] == [f"{t // 4:02d}:{(t % 4) * 15:02d}" for t in range(N)]
    assert arr96(s["actual"]) and arr96(s["yesterday"])
    assert set(s["plans"]) == {"you", "scenario", "perfect", "naive_rule"}
    you = s["plans"]["you"]
    assert set(you) == YOU_KEYS, f"you: extra {set(you) - YOU_KEYS}, missing {YOU_KEYS - set(you)}"
    for name in ("scenario", "perfect", "naive_rule"):
        assert set(s["plans"][name]) == PLAN_KEYS, (name, set(s["plans"][name]) ^ PLAN_KEYS)
    for name, p in s["plans"].items():
        for k in ("charge", "discharge", "soc", "cash", "cum"):
            assert arr96(p[k]), f"{name}.{k}"
        for k in ("gross_rs", "wear_rs", "net_rs", "mwh_discharged"):
            assert num(p[k]), f"{name}.{k}"
        # the fixed rule's feasibility has its own test (test_fixed_rule_plan_is_physically_feasible)
        check_plan_arithmetic(name, p, s["actual"], s["battery"], soc_bounds=(name != "naive_rule"))
    assert you["intent"] == list(intent) and arr96(you["intent"], int)
    assert isinstance(you["clipped"], list) and len(you["clipped"]) == N
    assert set(you["clipped"]) <= {"", "full", "empty", "cycle"}
    assert isinstance(you["n_clipped"], int) and you["n_clipped"] == sum(1 for k in you["clipped"] if k)
    E = s["battery"]["energy_mwh"]
    assert num(you["leftover_mwh"]) and you["leftover_mwh"] >= 0
    assert math.isclose(you["leftover_mwh"], max(0.0, you["soc"][-1] - s["battery"]["soc_start"] * E), abs_tol=1e-6)
    # flows only where painted
    for t in range(N):
        if intent[t] != 1:
            assert you["charge"][t] == 0, f"charge at block {t} without a buy"
        if intent[t] != -1:
            assert you["discharge"][t] == 0, f"discharge at block {t} without a sell"
    # capture, tie band, outcome
    perfect = s["plans"]["perfect"]["net_rs"]
    for name, p in s["plans"].items():
        if perfect > 0:
            assert math.isclose(p["capture"], p["net_rs"] / perfect, rel_tol=1e-9, abs_tol=1e-12), name
        else:
            assert p["capture"] is None, f"{name}: capture must be null when perfect <= 0"
    res = s["result"]
    assert set(res) == {"vs_scenario_rs", "outcome", "tie_band_rs"}
    vs = you["net_rs"] - s["plans"]["scenario"]["net_rs"]
    assert math.isclose(res["vs_scenario_rs"], vs, abs_tol=1e-6)
    assert math.isclose(res["tie_band_rs"], 0.005 * perfect, abs_tol=1e-9) or (perfect <= 0 and res["tie_band_rs"] == 0)
    want = "tie" if abs(vs) <= res["tie_band_rs"] else ("win" if vs > 0 else "loss")
    assert res["outcome"] == want, (res, want)
    # nobody beats hindsight
    for name in ("you", "scenario", "naive_rule"):
        assert s["plans"][name]["net_rs"] <= perfect + 1e-6, f"{name} beat perfect hindsight"
    assert "actual" in s  # only after Run


@pytest.mark.parametrize("b", BATTERY_QS, ids=lambda b: qs(b) or "default")
def test_simulate_contract_random_intents(b):
    rng = np.random.default_rng(len(qs(b)))
    for date in (DEMO, STORY, "2026-06-11", "2025-08-14"):
        g = game(date, b)
        intents = [rand_intent(rng) for _ in range(6)] + [g["presets"]["copy_yesterday"], g["presets"]["noon_rule"],
                                                          [0] * N, [1] * N, [-1] * N, [1, -1] * 48]
        for x in intents:
            s = simulate(date, x, b)
            check_sim_response(s, date, x, b)
            np.testing.assert_allclose(s["yesterday"], g["yesterday"], atol=1e-9)


@pytest.mark.parametrize("b", [{}, {"energy": 4}, {"energy": 5}, {"energy": 8}, {"power": 0.5, "energy": 8, "rte": 0.6, "cycles": 0.5},
                               {"power": 0.5, "energy": 3}], ids=lambda b: qs(b) or "default")
def test_fixed_rule_plan_is_physically_feasible(b):
    """The fixed-rule (naive_rule) plan shown beside the player's must stay inside the battery's
    SoC band, i.e. never sell energy it did not buy. Checked on /api/simulate and /api/day."""
    s = simulate(DEMO, [0] * N, b)
    d = c.get(f"/api/day/{DEMO}{qs(b)}").json()
    bat = s["battery"]
    E = bat["energy_mwh"]
    lo, hi = bat["soc_min"] * E - 1e-6, bat["soc_max"] * E + 1e-6
    for src, plan in (("simulate", s["plans"]["naive_rule"]), ("day", d["plans"]["naive_rule"])):
        soc = plan["soc"]
        bought = sum(plan["charge"]) * DT * bat["rte"] ** 0.5
        sold_from_store = sum(plan["discharge"]) * DT / bat["rte"] ** 0.5
        assert lo <= min(soc) and max(soc) <= hi, (
            f"{src} {qs(b)}: fixed-rule SoC runs {min(soc):.3f}..{max(soc):.3f} MWh, band is {lo:.3f}..{hi:.3f}; "
            f"it stores {bought:.3f} MWh but draws {sold_from_store:.3f} MWh")


def test_simulate_you_equals_engine():
    from peakshift.optimize.dispatch import Battery, schedule_value
    from peakshift.simulate import simulate_intent
    rng = np.random.default_rng(5)
    for b in BATTERY_QS:
        for _ in range(5):
            x = rand_intent(rng)
            s = simulate(DEMO, x, b)
            bat = Battery(**s["battery"])
            sim = simulate_intent(x, bat)
            np.testing.assert_allclose(s["plans"]["you"]["charge"], sim["charge_mw"], atol=1e-9)
            np.testing.assert_allclose(s["plans"]["you"]["discharge"], sim["discharge_mw"], atol=1e-9)
            np.testing.assert_allclose(s["plans"]["you"]["soc"], sim["soc_mwh"], atol=1e-9)
            assert s["plans"]["you"]["clipped"] == list(sim["clipped"])
            assert math.isclose(s["plans"]["you"]["net_rs"], schedule_value(sim, s["actual"], bat)["net_rs"], abs_tol=1e-6)


@pytest.mark.parametrize("b", BATTERY_QS, ids=lambda b: qs(b) or "default")
@pytest.mark.parametrize("date", [DEMO, STORY, "2026-06-11", "2024-11-10"])
def test_simulate_reference_plans_equal_day_endpoint(date, b):
    s = simulate(date, [0] * N, b)
    d = c.get(f"/api/day/{date}{qs(b)}").json()
    np.testing.assert_allclose(s["actual"], d["actual"], atol=1e-9)
    for name in ("scenario", "perfect", "naive_rule"):
        sp, dp = s["plans"][name], d["plans"][name]
        assert math.isclose(sp["net_rs"], dp["net_rs"], rel_tol=1e-9, abs_tol=1e-6), (name, sp["net_rs"], dp["net_rs"])
        for k in ("charge", "discharge", "soc"):
            np.testing.assert_allclose(sp[k], dp[k], atol=1e-6, err_msg=f"{name}.{k}")
        if "cash" in dp:
            np.testing.assert_allclose(sp["cash"], dp["cash"], atol=1e-6, err_msg=f"{name}.cash")


def test_simulate_scenario_is_optimise_on_scenario_prices():
    import pandas as pd
    from api.main import prices
    from peakshift.evaluate import scenario_prices
    from peakshift.optimize.dispatch import Battery, optimise_day, schedule_value
    for date in (DEMO, "2025-02-02"):
        for b in BATTERY_QS[:3]:
            g = game(date, b)
            bat = Battery(**g["battery"])
            f = g["forecast"]
            sched = optimise_day(scenario_prices(f["p10"], f["p50"], f["p90"]), bat)
            a = prices().loc[pd.Timestamp(date)].to_numpy()
            want = schedule_value(sched, a, bat)["net_rs"]
            got = simulate(date, [0] * N, b)["plans"]["scenario"]["net_rs"]
            assert math.isclose(got, want, rel_tol=1e-6, abs_tol=1e-4), (date, b, got, want)


def test_demo_day_story_numbers():
    """The numbers the demo script reads out loud."""
    g = game(DEMO)
    s = simulate(DEMO, g["presets"]["copy_yesterday"])
    p = s["plans"]
    assert round(p["you"]["capture"], 3) == 0.864
    assert round(p["scenario"]["capture"], 3) == 0.958
    assert round(s["result"]["vs_scenario_rs"]) == -1010
    assert s["result"]["outcome"] == "loss"
    assert p["you"]["n_clipped"] == 2 and p["you"]["leftover_mwh"] == 0
    story = simulate(STORY, [0] * N)
    assert round(story["plans"]["perfect"]["net_rs"]) == 12572
    jun = game("2026-06-11")
    sj = simulate("2026-06-11", jun["presets"]["copy_yesterday"])
    assert round(sj["plans"]["you"]["capture"], 3) == 0.588
    assert round(sj["plans"]["scenario"]["capture"], 3) == 0.997


def test_all_three_outcomes_reachable_and_consistent():
    """win: replay the perfect plan's blocks on a day PeakShift misses; tie: replay PeakShift's own
    blocks; loss: copy yesterday on the demo day."""
    seen = {}
    for date in (DEMO, STORY, "2026-06-11", "2025-08-14", "2025-01-15", "2024-07-07", "2025-10-21"):
        s0 = simulate(date, [0] * N)
        for src in ("perfect", "scenario"):
            plan = s0["plans"][src]
            x = [1 if c - d > 1e-6 else (-1 if d - c > 1e-6 else 0) for c, d in zip(plan["charge"], plan["discharge"])]
            s = simulate(date, x)
            check_sim_response(s, date, x, {})
            seen.setdefault(s["result"]["outcome"], (date, src))
    g = game(DEMO)
    seen.setdefault(simulate(DEMO, g["presets"]["copy_yesterday"])["result"]["outcome"], (DEMO, "copy"))
    assert {"win", "tie", "loss"} <= set(seen), seen


def test_zero_perfect_day_capture_null_and_tie_band_zero():
    """A day where wear makes every trade unprofitable: the perfect plan is to do nothing."""
    b = {"rte": 0.6, "wear": 5000}
    s = simulate("2024-04-13", [0] * N, b)
    assert s["plans"]["perfect"]["net_rs"] <= 1e-9
    for name, p in s["plans"].items():
        assert p["capture"] is None, f"{name}.capture should be null when perfect <= 0, got {p['capture']}"
    assert s["result"]["tie_band_rs"] == 0
    check_sim_response(s, "2024-04-13", [0] * N, b)
    s2 = simulate("2024-04-13", [1] * 8 + [0] * 64 + [-1] * 7 + [0] * 17, b)
    check_sim_response(s2, "2024-04-13", [1] * 8 + [0] * 64 + [-1] * 7 + [0] * 17, b)


def test_simulate_does_not_poison_caches():
    """Interleave calls with different intents and batteries; reference plans must not drift."""
    first = simulate(DEMO, [0] * N)
    rng = np.random.default_rng(8)
    for b in BATTERY_QS:
        simulate(DEMO, rand_intent(rng), b)
        c.get(f"/api/day/{DEMO}{qs(b)}")
        c.get(f"/api/game/{DEMO}{qs(b)}")
    again = simulate(DEMO, [0] * N)
    for name in ("scenario", "perfect", "naive_rule"):
        assert again["plans"][name] == first["plans"][name], name
    assert again["actual"] == first["actual"]


def test_simulate_concurrent_requests_agree_with_sequential():
    jobs = []
    rng = np.random.default_rng(13)
    for date in ("2025-04-04", "2025-04-05", "2025-04-06", "2025-04-07", DEMO, STORY):
        for b in BATTERY_QS[:3]:
            jobs.append((date, rand_intent(rng), b))

    def run(job):
        date, x, b = job
        r = cx.post("/api/simulate", json={"date": date, "intent": x, **b})
        return r.status_code, (r.json() if r.status_code == 200 else r.text)

    with ThreadPoolExecutor(max_workers=8) as ex:
        par = list(ex.map(run, jobs))
    for job, (code, body) in zip(jobs, par):
        assert code == 200, (job[0], job[2], body)
        seq = simulate(job[0], job[1], job[2])
        for name in ("you", "scenario", "perfect", "naive_rule"):
            assert math.isclose(body["plans"][name]["net_rs"], seq["plans"][name]["net_rs"], abs_tol=1e-6), (job[0], name)


# ================================================================ /api/simulate: validation
def _post(body, raw=None):
    if raw is not None:
        return cx.post("/api/simulate", content=raw, headers={"content-type": "application/json"})
    return cx.post("/api/simulate", json=body)


BAD_BODIES = {
    "len95": {"date": DEMO, "intent": [0] * 95},
    "len97": {"date": DEMO, "intent": [0] * 97},
    "len0": {"date": DEMO, "intent": []},
    "len192": {"date": DEMO, "intent": [0] * 192},
    "value2": {"date": DEMO, "intent": [2] + [0] * 95},
    "value-2": {"date": DEMO, "intent": [-2] + [0] * 95},
    "float0.5": {"date": DEMO, "intent": [0.5] + [0] * 95},
    "float1.0": {"date": DEMO, "intent": [1.0] + [0] * 95},
    "float0.0": {"date": DEMO, "intent": [0.0] * 96},
    "bool": {"date": DEMO, "intent": [True] + [0] * 95},
    "string1": {"date": DEMO, "intent": ["1"] + [0] * 95},
    "null_entry": {"date": DEMO, "intent": [None] + [0] * 95},
    "nested": {"date": DEMO, "intent": [[1]] + [0] * 95},
    "intent_string": {"date": DEMO, "intent": "0" * 96},
    "intent_object": {"date": DEMO, "intent": {str(i): 0 for i in range(96)}},
    "intent_null": {"date": DEMO, "intent": None},
    "missing_intent": {"date": DEMO},
    "missing_date": {"intent": [0] * 96},
    "bad_date": {"date": "2026-13-01", "intent": [0] * 96},
    "date_number": {"date": 20261129, "intent": [0] * 96},
    "extra_key": {"date": DEMO, "intent": [0] * 96, "cheat": 1},
    "extra_actual": {"date": DEMO, "intent": [0] * 96, "actual": [0] * 96},
    "extra_soc_start": {"date": DEMO, "intent": [0] * 96, "soc_start": 0.5},
    "power0": {"date": DEMO, "intent": [0] * 96, "power": 0},
    "power_neg": {"date": DEMO, "intent": [0] * 96, "power": -1},
    "power51": {"date": DEMO, "intent": [0] * 96, "power": 50.01},
    "energy0": {"date": DEMO, "intent": [0] * 96, "energy": 0},
    "energy201": {"date": DEMO, "intent": [0] * 96, "energy": 200.01},
    "rte0.5": {"date": DEMO, "intent": [0] * 96, "rte": 0.5},
    "rte1.01": {"date": DEMO, "intent": [0] * 96, "rte": 1.01},
    "cycles0": {"date": DEMO, "intent": [0] * 96, "cycles": 0},
    "cycles3.01": {"date": DEMO, "intent": [0] * 96, "cycles": 3.01},
    "wear_neg": {"date": DEMO, "intent": [0] * 96, "wear": -0.01},
    "wear5001": {"date": DEMO, "intent": [0] * 96, "wear": 5000.01},
    "power_null": {"date": DEMO, "intent": [0] * 96, "power": None},
    "power_str": {"date": DEMO, "intent": [0] * 96, "power": "big"},
    "body_list": [{"date": DEMO, "intent": [0] * 96}],
    "body_string": "hello",
}


@pytest.mark.parametrize("name", list(BAD_BODIES))
def test_simulate_422_matrix(name):
    r = _post(BAD_BODIES[name])
    assert r.status_code == 422, f"{name}: {r.status_code} {r.text[:200]}"
    assert r.headers["content-type"].startswith("application/json")


@pytest.mark.parametrize("raw", [
    b"", b"not json", b"{", b'{"date": "2026-11-29", "intent": [0,0]', b"null", b"[]",
    b'{"date": "2026-11-29", "intent": [' + b",".join([b"0"] * 96) + b'], "power": NaN}',
    b'{"date": "2026-11-29", "intent": [' + b",".join([b"0"] * 96) + b'], "wear": Infinity}',
    b'{"date": "2026-11-29", "intent": [NaN' + b",0" * 95 + b"]}",
    b'{"date": "2026-11-29", "intent": [-Infinity' + b",0" * 95 + b"]}",
], ids=["empty", "not-json", "truncated", "truncated2", "null", "array", "power-NaN", "wear-Infinity",
        "intent-NaN", "intent-negInf"])
def test_simulate_malformed_json_is_422_not_500(raw):
    r = _post(None, raw=raw)
    assert r.status_code == 422, f"{raw[:60]!r}: {r.status_code} {r.text[:200]}"


def test_simulate_wrong_content_type_and_method():
    r = cx.post("/api/simulate", data={"date": DEMO})
    assert r.status_code == 422
    for m in ("get", "put", "delete", "patch"):
        r = getattr(cx, m)("/api/simulate")
        assert r.status_code in (404, 405), (m, r.status_code)
        assert r.headers["content-type"].startswith("application/json"), (m, r.headers["content-type"])


def test_simulate_huge_intent_rejected_fast():
    t = time.perf_counter()
    r = _post({"date": DEMO, "intent": [0] * 200_000})
    assert r.status_code == 422
    assert time.perf_counter() - t < 5


@pytest.mark.parametrize("date,code", [("2030-01-01", 404), ("2029-12-04", 404), ("2023-06-15", 404), ("2024-03-31", 404)])
def test_simulate_404s(date, code):
    r = cx.post("/api/simulate", json={"date": date, "intent": [0] * N})
    assert r.status_code == code, (date, r.status_code, r.text[:200])
    assert "detail" in r.json()
    if date in ("2023-06-15", "2024-03-31"):
        rng = game(DEMO)["range"]
        assert rng["start"] in r.json()["detail"] and rng["end"] in r.json()["detail"], r.json()


def test_simulate_presets_round_trip_for_every_battery():
    """Whatever the battery, the presets /api/game hands out must be accepted by /api/simulate and
    must not paint cells that move no energy."""
    problems = []
    for b in BATTERY_QS:
        for date in (DEMO, STORY, "2025-08-14"):
            g = game(date, b)
            for name, x in g["presets"].items():
                s = simulate(date, x, b)
                you = s["plans"]["you"]
                if name == "copy_yesterday":
                    if not (1 in x and -1 in x):
                        problems.append(f"{date} {qs(b)}: copy_yesterday preset never {'sells' if 1 in x else 'buys'}")
                    dead = [t for t in range(N) if x[t] and you["charge"][t] == 0 and you["discharge"][t] == 0]
                    if dead:
                        problems.append(f"{date} {qs(b)}: copy_yesterday paints {len(dead)} cells that move no energy "
                                        f"({[you['clipped'][t] for t in dead][:3]}...)")
    assert not problems, "\n".join(problems)


# ================================================================ unknown /api paths
@pytest.mark.parametrize("path", ["/api/xyz", "/api/", "/api", "/API/xyz", "/Api/Game/2026-11-29x/extra", "/api/game",
                                  "/api/meta/extra", "/api/day", "/api/simulate/extra", "/api/../api/xyz",
                                  "/api/game/2026-11-29/actual"])
def test_unknown_api_paths_are_json_404(path):
    r = cx.get(path)
    assert r.status_code == 404, (path, r.status_code)
    assert r.headers["content-type"].startswith("application/json"), (path, r.headers["content-type"])
    assert "<html" not in r.text.lower()


def test_unknown_api_post_is_json():
    r = cx.post("/api/xyz", json={})
    assert r.status_code in (404, 405)
    assert r.headers["content-type"].startswith("application/json")


# ================================================================ static site safety net
DIST = Path(os.environ.get("PEAKSHIFT_DIST") or (ROOT / "web" / "dist"))
if not DIST.is_absolute():
    DIST = ROOT / DIST
needs_dist = pytest.mark.skipif(not (DIST / "index.html").exists(), reason="no built web app")


def raw_get(path: str):
    """Call the ASGI app with an un-normalised path (httpx would collapse ../ on the client)."""
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": unquote(path), "raw_path": path.encode("latin-1", "replace"), "root_path": "",
             "query_string": b"", "headers": [(b"host", b"testserver")], "client": ("127.0.0.1", 5000),
             "server": ("testserver", 80)}
    msgs, sent = [], []

    async def receive():
        if not sent:
            sent.append(1)
            return {"type": "http.request", "body": b"", "more_body": False}
        await asyncio.Event().wait()

    async def send(m):
        msgs.append(m)

    async def go():
        await asyncio.wait_for(app(scope, receive, send), timeout=10)

    asyncio.run(go())
    start = next(m for m in msgs if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in msgs if m["type"] == "http.response.body")
    headers = {k.decode().lower(): v.decode() for k, v in start["headers"]}
    return start["status"], headers, body


SOURCE_MARKERS = (b"from fastapi", b"def spa", b"import ", b"[pytest]", b"lru_cache", b"PEAKSHIFT", b"[extensions]",
                  b"; for 16-bit app support")

TRAVERSALS = [
    "/..%2f..%2fapi%2fmain.py",
    "/assets/../../api/main.py",
    "/assets/..%2f..%2f..%2fapi%2fmain.py",
    "/assets/%2e%2e/%2e%2e/%2e%2e/api/main.py",
    "/%2e%2e/%2e%2e/api/main.py",
    "/../../api/main.py",
    "/..%5c..%5capi%5cmain.py",
    "/assets/..%5c..%5c..%5capi%5cmain.py",
    "/....//....//api/main.py",
    "/..%252f..%252fapi%252fmain.py",
    "/%c0%ae%c0%ae/%c0%ae%c0%ae/api/main.py",
    "/D:/Projects/Hackathons/Buildathon/api/main.py",
    "/D:%5cProjects%5cHackathons%5cBuildathon%5capi%5cmain.py",
    "/C:/Windows/win.ini",
    "//etc/passwd",
    "/..%2f..%2fpytest.ini",
    "/..%2f..%2frequirements.txt",
    "/..%2f..%2fsrc%2fpeakshift%2fsimulate.py",
    "/..%2fdist-known-good%2findex.html",
    "/assets/../index.html/../../../api/main.py",
    "/index.html%00/../../../api/main.py",
]


@needs_dist
@pytest.mark.parametrize("path", TRAVERSALS)
def test_path_traversal_never_leaks_source(path):
    status, headers, body = raw_get(path)
    assert status != 500, f"{path}: 500"
    for m in SOURCE_MARKERS:
        assert m not in body, f"{path}: response contains {m!r}"
    if status == 200:  # only the SPA shell may come back
        assert body.lstrip().lower().startswith(b"<!doctype html"), f"{path}: served a non-HTML file"
    r = cx.get(path)  # and through the normal client
    assert r.status_code != 500
    for m in SOURCE_MARKERS:
        assert m not in r.content, f"{path} (client): response contains {m!r}"


@needs_dist
@pytest.mark.parametrize("path", ["/%00", "/index.html%00.js", "/CON", "/NUL", "/COM1", "/aux.js", "/" + "a" * 3000,
                                  "/index.html::$DATA", "/assets/::$DATA", "/%ff%fe", "/" + "%2e%2e%2f" * 50 + "x"])
def test_weird_static_paths_never_500_or_hang(path):
    status, headers, body = raw_get(path)
    assert status in (200, 404), (path, status)
    if status == 200:
        assert body.lstrip().lower().startswith(b"<!doctype html") or headers.get("content-type", "").startswith("image/")


@needs_dist
@pytest.mark.parametrize("path", ["/", "/index.html", "/plan", "/some/deep/route", "/proof?d=2026-11-29"])
def test_index_is_no_cache(path):
    r = cx.get(path)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html"), (path, r.status_code)
    assert "no-cache" in r.headers.get("cache-control", "").lower(), (path, r.headers.get("cache-control"))


@needs_dist
def test_real_assets_still_served():
    files = [p for p in (DIST / "assets").iterdir() if p.is_file()] if (DIST / "assets").exists() else []
    for p in files[:5]:
        r = cx.get(f"/assets/{p.name}")
        assert r.status_code == 200 and r.content == p.read_bytes(), p.name
    for p in DIST.iterdir():
        if p.is_file() and p.name != "index.html":
            r = cx.get(f"/{p.name}")
            assert r.status_code == 200 and r.content == p.read_bytes(), p.name
    r = cx.get("/assets/does-not-exist.js")
    assert r.status_code == 404


# ================================================================ performance
def _timed(fn, n=12):
    fn()
    fn()  # warm
    ts = []
    for _ in range(n):
        t = time.perf_counter()
        fn()
        ts.append(time.perf_counter() - t)
    return float(np.median(ts)), max(ts)


@pytest.mark.parametrize("b", [{}, BATTERY_QS[1], BATTERY_QS[3]], ids=lambda b: qs(b) or "default")
def test_perf_game_warm(b):
    med, mx = _timed(lambda: c.get(f"/api/game/{DEMO}{qs(b)}"))
    assert mx < 0.150, f"/api/game warm: median {med * 1000:.1f} ms, max {mx * 1000:.1f} ms"


@pytest.mark.parametrize("b", [{}, BATTERY_QS[1], BATTERY_QS[3]], ids=lambda b: qs(b) or "default")
def test_perf_simulate_warm(b):
    x = game(DEMO, b)["presets"]["copy_yesterday"]
    body = {"date": DEMO, "intent": x, **b}
    med, mx = _timed(lambda: c.post("/api/simulate", json=body))
    assert mx < 0.150, f"/api/simulate warm: median {med * 1000:.1f} ms, max {mx * 1000:.1f} ms"


def test_perf_simulate_cold_day_reasonable():
    """A Random-day click hits an uncached day: it must still feel instant on stage."""
    ts = []
    for date in ("2024-06-03", "2024-09-17", "2025-03-22", "2025-12-30"):
        t = time.perf_counter()
        game(date)
        simulate(date, [0] * N)
        ts.append(time.perf_counter() - t)
    assert max(ts) < 0.5, [round(t * 1000) for t in ts]
