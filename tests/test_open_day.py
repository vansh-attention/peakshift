"""The open day: the first day IEX has not cleared, planned now and scored once its prices arrive.

scripts/refresh_live.py writes data/processed/forecast_live.parquet; without it there is no open
day and the API tests here are skipped (the feature tests at the bottom always run)."""

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.main import app, forecast_day, live_forecasts, open_days, prices, settled_days
from peakshift.forecast import make_features

c = TestClient(app)
OPEN = [d.date().isoformat() for d in open_days()]
needs_open = pytest.mark.skipif(not OPEN, reason="no open day: run scripts/refresh_live.py")
N = 96


def _iso_shift(iso: str, days: int) -> str:
    return (pd.Timestamp(iso) + pd.Timedelta(days=days)).date().isoformat()


@needs_open
def test_open_day_game_payload():
    d = OPEN[-1]
    g = c.get(f"/api/game/{d}").json()
    assert g["settled"] is False
    assert g["clears_at"] == f"{_iso_shift(d, -1)}T13:00:00+05:30"
    assert g["range"]["open"] == OPEN and g["range"]["end"] < d
    # The shading is the last cleared day's real prices, and the forecast is whole.
    prev = prices().loc[pd.Timestamp(_iso_shift(d, -1))].to_numpy()
    assert np.allclose(g["yesterday"], prev)
    for k in ("p10", "p50", "p90"):
        assert len(g["forecast"][k]) == N and all(0 <= v <= g["cap"] for v in g["forecast"][k])
    assert "actual" not in g


@needs_open
def test_open_day_cannot_be_raced_yet():
    r = c.post("/api/simulate", json={"date": OPEN[-1], "intent": [0] * N})
    assert r.status_code == 409 and OPEN[-1] in r.json()["detail"]


@needs_open
def test_lock_seals_both_plans_and_scores_nothing():
    d = OPEN[-1]
    intent = [1] * 8 + [0] * 64 + [-1] * 8 + [0] * 16
    r = c.post("/api/lock", json={"date": d, "intent": intent})
    assert r.status_code == 200, r.text
    L = r.json()
    assert L["settled"] is False and L["date"] == d
    you, ps = L["plans"]["you"], L["plans"]["scenario"]
    assert you["intent"] == intent
    b = L["battery"]
    lo, hi = b["soc_min"] * b["energy_mwh"] - 1e-6, b["soc_max"] * b["energy_mwh"] + 1e-6
    for p in (you, ps):
        assert len(p["charge"]) == N and len(p["discharge"]) == N
        assert all(lo <= s <= hi for s in p["soc"])
        assert p["mwh_discharged"] <= p["mwh_charged"] + 1e-9
    assert ps["mwh_discharged"] > 0, "PeakShift should plan to trade on a normal day"
    assert 0 <= L["agree_blocks"] <= N
    flat = repr(L)
    for k in ("net_rs", "gross_rs", "actual", "capture"):
        assert k not in flat, f"a lock must not carry a score ({k})"


@needs_open
def test_lock_matches_the_game_forecast():
    """PeakShift's sealed plan comes from the same forecast the game shows."""
    from api.main import Battery, scenario_schedule
    d = OPEN[-1]
    L = c.post("/api/lock", json={"date": d, "intent": [0] * N}).json()
    s = scenario_schedule(forecast_day(pd.Timestamp(d)), Battery())
    assert np.allclose(L["plans"]["scenario"]["charge"], s["charge_mw"].to_numpy())
    assert L["agree_blocks"] == int(((s["charge_mw"] - s["discharge_mw"]).abs() <= 1e-6).sum())


def test_lock_refuses_a_cleared_day():
    r = c.post("/api/lock", json={"date": "2026-11-29", "intent": [0] * N})
    assert r.status_code == 409


@pytest.mark.parametrize("body", [
    {"date": "2026-11-29", "intent": [0] * 95},
    {"date": "2026-11-29", "intent": [2] * N},
    {"date": "2026-11-29", "intent": [0.0] * N},
    {"date": "not-a-date", "intent": [0] * N},
])
def test_lock_validates_like_simulate(body):
    assert c.post("/api/lock", json=body).status_code == 422


def test_lock_unknown_day_404():
    r = c.post("/api/lock", json={"date": "2030-01-01", "intent": [0] * N})
    assert r.status_code == 404 and "2030-01-01" in r.json()["detail"]


def test_live_forecasts_have_no_look_ahead():
    live = live_forecasts()
    if live is None:
        pytest.skip("no forecast_live.parquet")
    assert (pd.to_datetime(live["trained_to"]) < live["date"]).all()
    for d, g in live.groupby("date"):
        assert len(g) == N and (g["p10"] <= g["p50"]).all() and (g["p50"] <= g["p90"]).all()
        prev = d - pd.Timedelta(days=1)
        if prev in prices().index:  # naive1 is the day before's real price
            assert np.allclose(g.sort_values("block")["naive1"], prices().loc[prev].to_numpy())


def test_cleared_live_days_race_normally():
    """Days the refresh added after the backtest are full game days once cleared."""
    live = live_forecasts()
    if live is None:
        pytest.skip("no forecast_live.parquet")
    cleared = [d for d in sorted(live["date"].unique()) if pd.Timestamp(d) in prices().index]
    if not cleared:
        pytest.skip("no cleared live day")
    d = pd.Timestamp(cleared[0]).date().isoformat()
    g = c.get(f"/api/game/{d}").json()
    assert g["settled"] is True and g["clears_at"] is None
    s = c.post("/api/simulate", json={"date": d, "intent": g["presets"]["copy_yesterday"]})
    assert s.status_code == 200 and s.json()["plans"]["scenario"]["net_rs"] is not None


def test_meta_lists_open_days():
    m = c.get("/api/meta").json()
    assert m["open_days"] == OPEN
    assert m["forecast_end"] == settled_days()[-1].date().isoformat()


# ---------- features for a day nobody knows yet ----------
def _toy():
    days = pd.date_range("2026-01-01", periods=10, freq="D")
    mat = pd.DataFrame(np.arange(10 * N, dtype=float).reshape(10, N), index=days)
    cap = pd.Series(10000.0, index=days)
    return mat, cap


def test_make_features_keeps_the_open_day_only_when_asked():
    mat, cap = _toy()
    open_day = mat.index[-1] + pd.Timedelta(days=1)
    ext = mat.reindex(mat.index.union(pd.DatetimeIndex([open_day])))
    dropped = make_features(ext, cap)
    kept = make_features(ext, cap, keep_unknown=True)
    assert open_day not in set(dropped["date"])
    row = kept[kept["date"] == open_day].sort_values("block")
    assert len(row) == N and row["y"].isna().all()
    assert np.allclose(row["lag1"], mat.iloc[-1].to_numpy())  # yesterday = the last known day
    assert np.allclose(row["lag7"], mat.iloc[-7].to_numpy())
    assert (row["cap"] == 10000).all()
    # Every known day is identical either way.
    known = kept[kept["date"] != open_day].reset_index(drop=True)
    pd.testing.assert_frame_equal(known, dropped.reset_index(drop=True))
