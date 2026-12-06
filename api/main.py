"""PeakShift web API: a thin layer over src/peakshift (no model logic lives here).

Run:  PYTHONPATH=src .venv/Scripts/python -m uvicorn api.main:app --port 8000
"""

from __future__ import annotations

import datetime as dt  # `date` is shadowed by the day() handler's path parameter
import hashlib
import importlib.metadata
import json
import math
import os
import sys
import tempfile
from dataclasses import asdict, fields, replace
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal, NamedTuple

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator

# Vercel sets no PYTHONPATH: make src/ importable from here (a no-op locally, where start.bat sets it).
_SRC = Path(__file__).resolve().parents[1] / "src"
if _SRC.is_dir() and str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

import peakshift.evaluate as _evaluate_mod
import peakshift.optimize.dispatch as _dispatch_mod
from peakshift import finance
from peakshift.backtest import day_matrix, load_prices
from peakshift.data.build import PROCESSED, ROOT
from peakshift.evaluate import scenario_prices
from peakshift.optimize.dispatch import DT, Battery, optimise_day, schedule_value
from peakshift.simulate import (
    fixed_rule_schedule,
    full_power_blocks,
    leftover_mwh,
    net_cash_path,
    preset_copy_yesterday,
    preset_noon_rule,
    simulate_intent,
)

# Telemetry off: the installed opentelemetry-api is older than FastAPI expects, and we need none.
app = FastAPI(title="PeakShift API", telemetry={"tracing": False, "metrics": False, "logs": False, "auto_configure": False})


def _dist_dir() -> Path:
    """The built React app; PEAKSHIFT_DIST (absolute, or relative to the repo root) overrides it."""
    raw = os.environ.get("PEAKSHIFT_DIST", "").strip()
    if not raw:
        return ROOT / "web" / "dist"
    p = Path(raw)
    return p if p.is_absolute() else ROOT / p


DIST = _dist_dir()
DEFAULT_CAP = 10000.0  # ₹/MWh, the IEX day-ahead ceiling for the forecast period
ON_VERCEL = bool(os.environ.get("VERCEL"))  # "1" on Vercel at build and run time


# ---------- cached data ----------
@lru_cache(maxsize=1)
def prices() -> pd.DataFrame:
    return day_matrix(load_prices("dam"))


@lru_cache(maxsize=1)
def forecasts() -> pd.DataFrame:
    fc = pd.read_parquet(PROCESSED / "forecast_dam.parquet")
    fc["date"] = pd.to_datetime(fc["date"])
    return fc


@lru_cache(maxsize=1)
def live_forecasts() -> pd.DataFrame | None:
    """Forecasts for the days after the backtest file, from scripts/refresh_live.py, or None."""
    p = PROCESSED / "forecast_live.parquet"
    if not p.exists():
        return None
    fc = pd.read_parquet(p)
    fc["date"] = pd.to_datetime(fc["date"])
    return fc


@lru_cache(maxsize=1)
def _forecast_days() -> dict:
    """date -> that day's 96 forecast rows sorted by block (only complete days). The backtest file
    wins; the live file adds the days after it, including the open day IEX has not cleared."""
    out = {}
    for d, g in forecasts().groupby("date"):
        if len(g) == 96:
            out[pd.Timestamp(d)] = g.sort_values("block").reset_index(drop=True)
    live = live_forecasts()
    if live is not None:
        for d, g in live.groupby("date"):
            d = pd.Timestamp(d)
            if d not in out and len(g) == 96:
                out[d] = g.sort_values("block").reset_index(drop=True)
    return out


@lru_cache(maxsize=1)
def settled_days() -> list:
    """Game days whose prices have cleared, oldest first."""
    p = prices().index
    return sorted(d for d in _forecast_days() if d in p)


@lru_cache(maxsize=1)
def open_days() -> list:
    """Days with a forecast but no cleared prices yet: planned now, scored once IEX clears them."""
    p = prices().index
    return sorted(d for d in _forecast_days() if d not in p)


def clears_at(d: pd.Timestamp) -> str:
    """When IEX publishes day d's prices: about 1 pm IST on the day before (ISO, with offset)."""
    return f"{iso(d - pd.Timedelta(days=1))}T13:00:00+05:30"


def forecast_day(d: pd.Timestamp) -> pd.DataFrame | None:
    """The 96 forecast rows for a date, or None. Do not mutate the returned frame."""
    return _forecast_days().get(d)


@lru_cache(maxsize=1)
def caps() -> pd.Series:
    """Price cap in force on each date (max of the cap column)."""
    df = load_prices("dam")
    return df.groupby("date")["cap"].max()


def proof() -> dict | None:
    p = PROCESSED / "proof.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def clean(x):
    """Make numpy / NaN values JSON-safe."""
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if isinstance(x, np.ndarray):
        return clean(x.tolist())
    if isinstance(x, (np.floating, float)):
        f = float(x)
        return None if math.isnan(f) or math.isinf(f) else f
    if isinstance(x, np.integer):
        return int(x)
    if isinstance(x, np.bool_):
        return bool(x)
    return x


def block_time(b: int) -> str:
    return f"{b // 4:02d}:{(b % 4) * 15:02d}"


def soc_path(charge: np.ndarray, discharge: np.ndarray, bat: Battery) -> np.ndarray:
    e0 = bat.soc_start * bat.energy_mwh
    return e0 + np.cumsum((bat.eta * charge - discharge / bat.eta) * DT)


def iso(d: pd.Timestamp) -> str:
    return d.date().isoformat()


@app.exception_handler(RequestValidationError)
async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's 422, but JSON-safe: the error echoes the bad input, and a NaN or Infinity literal
    there would otherwise turn the 422 into a 500 (JSON has no non-finite numbers)."""
    return JSONResponse(status_code=422, content={"detail": clean(jsonable_encoder(exc.errors()))})


# ---------- featured days (env overridable) ----------
DEFAULT_DEMO_DAY = "2026-11-29"   # the game day in the demo
DEFAULT_STORY_DAY = "2026-12-02"  # the landing story day


def _pick_day(env: str, default: str) -> str:
    """Env value if it is a cleared date with a full forecast, else the default (else the last such day)."""
    days = settled_days()
    raw = os.environ.get(env, "").strip()
    if raw:
        try:
            ts = pd.Timestamp(raw)
            if not pd.isna(ts):  # "NaT" parses without raising
                d = ts.normalize()
                if d in days:
                    return iso(d)
        except (ValueError, TypeError, OverflowError, AttributeError):
            pass
    if pd.Timestamp(default) in days:
        return default
    return iso(days[-1]) if days else default


DEMO_DAY = _pick_day("PEAKSHIFT_DEMO_DAY", DEFAULT_DEMO_DAY)
STORY_DAY = _pick_day("PEAKSHIFT_STORY_DAY", DEFAULT_STORY_DAY)


# ---------- shared plan helpers ----------
def plan_payload(sched: pd.DataFrame, actual: np.ndarray, bat: Battery) -> dict:
    """One plan valued at ACTUAL prices: flows, SoC, per-block ₹ (cash), running ₹ (cum), totals."""
    c = sched["charge_mw"].to_numpy()
    dis = sched["discharge_mw"].to_numpy()
    cash = net_cash_path(sched, actual, bat)
    return {
        "charge": c,
        "discharge": dis,
        "soc": soc_path(c, dis, bat),
        "cash": cash,
        "cum": np.cumsum(cash),
        **schedule_value(sched, actual, bat),
    }


class RefPlans(NamedTuple):
    perfect: pd.DataFrame
    scenario: pd.DataFrame | None  # None when the date has no forecast
    naive_rule: pd.DataFrame


def scenario_schedule(fd: pd.DataFrame, bat: Battery) -> pd.DataFrame:
    """PeakShift's plan for a day: the LP on the expected price over its P10/P50/P90 forecast."""
    return optimise_day(scenario_prices(fd["p10"], fd["p50"], fd["p90"]), bat)


@lru_cache(maxsize=128)
def reference_plans(d: pd.Timestamp, bat: Battery) -> RefPlans:
    """Hindsight, PeakShift scenario and fixed-rule schedules for a date. Do not mutate the frames."""
    actual = prices().loc[d].to_numpy()
    fd = forecast_day(d)
    scen = scenario_schedule(fd, bat) if fd is not None else None
    return RefPlans(perfect=optimise_day(actual, bat), scenario=scen, naive_rule=fixed_rule_schedule(bat))


def _parse_day(date: str) -> pd.Timestamp:
    try:
        d = pd.Timestamp(date)
    except (ValueError, TypeError, OverflowError):
        raise HTTPException(422, f"Bad date {date!r}")
    # NaT parses without raising; "-1" parses as year -1, which datetime.date cannot hold
    if pd.isna(d) or not 1 <= d.year <= 9999:
        raise HTTPException(422, f"Bad date {date!r}")
    if d.tzinfo is not None:
        d = d.tz_localize(None)  # keep the wall-clock date the caller wrote
    return d.normalize()


def _game_range() -> dict:
    s = settled_days()
    return {"start": iso(s[0]), "end": iso(s[-1]), "open": [iso(d) for d in open_days()]}


def _game_day(d: pd.Timestamp) -> tuple[np.ndarray | None, pd.DataFrame]:
    """Actual prices (None for a day IEX has not cleared yet) and forecast rows for a game date,
    or a 404 that names the days that can be played."""
    fd = forecast_day(d)
    if fd is None:
        r = _game_range()
        extra = f"; {', '.join(r['open'])} can be planned before IEX clears it" if r["open"] else ""
        what = "No forecast" if d in prices().index else "No price data"
        raise HTTPException(404, f"{what} for {iso(d)}: game days run {r['start']} to {r['end']}{extra}")
    return (prices().loc[d].to_numpy() if d in prices().index else None), fd


def _battery(power: float, energy: float, rte: float, cycles: float, wear: float) -> Battery:
    return Battery(power_mw=power, energy_mwh=energy, rte=rte, cycles_per_day=cycles, deg_cost_rs_per_mwh=wear)


# ---------- endpoints ----------
@app.get("/api/meta")
def meta():
    fc = forecasts()
    p = prices()
    return clean({
        "forecast_start": fc["date"].min().date().isoformat(),
        "forecast_end": iso(settled_days()[-1]),  # backtest file, plus cleared days refresh_live.py added
        "open_days": [iso(d) for d in open_days()],
        "data_start": p.index.min().date().isoformat(),
        "data_end": p.index.max().date().isoformat(),
        "n_days": int(len(p)),
        "demo_day": DEMO_DAY,
        "story_day": STORY_DAY,
        "battery": asdict(Battery()),
        "project": asdict(finance.Project()),
        "assumptions": [
            "Price-taker: a 1 MW battery does not move the IEX clearing price.",
            "Battery: 1 MW / 2 MWh, 88% round-trip, 1 cycle per day, ₹500/MWh wear (adjustable).",
            "Capex default ₹0.75 Cr/MWh; tender tariff ₹2.3 lakh/MW/month (2026 auctions cleared ₹1.8–2.4).",
        ],
    })


@app.get("/api/day/{date}")
def day(
    date: str,
    power: float = Query(1.0, gt=0, le=50),
    energy: float = Query(2.0, gt=0, le=200),
    rte: float = Query(0.88, gt=0.5, le=1.0),
    cycles: float = Query(1.0, gt=0, le=3),
    wear: float = Query(500.0, ge=0, le=5000),
):
    try:
        d = pd.Timestamp(date)
    except ValueError:
        raise HTTPException(422, f"Bad date {date!r}")
    p = prices()
    if d not in p.index:
        raise HTTPException(404, f"No price data for {date}")
    bat = _battery(power, energy, rte, cycles, wear)
    actual = p.loc[d].to_numpy()

    fd = forecast_day(d)
    has_fc = fd is not None
    ref = reference_plans(d, bat)

    def plan(sched: pd.DataFrame) -> dict:
        return plan_payload(sched, actual, bat)

    out = {
        "date": d.date().isoformat(),
        "battery": asdict(bat),
        "time": [block_time(b) for b in range(96)],
        "actual": actual,
        "has_forecast": has_fc,
        "plans": {
            "perfect": plan(ref.perfect),
            "naive_rule": plan(ref.naive_rule),
        },
    }
    if has_fc:
        for col in ["p10", "p50", "p90", "lo80", "hi80", "naive1"]:
            out[col] = fd[col].to_numpy()
        out["plans"]["scenario"] = plan(ref.scenario)
        out["plans"]["forecast"] = plan(optimise_day(fd["p50"].to_numpy(), bat))
        out["plans"]["yesterday"] = plan(optimise_day(fd["naive1"].to_numpy(), bat))
    perfect = out["plans"]["perfect"]["net_rs"]
    for v in out["plans"].values():
        v["capture"] = v["net_rs"] / perfect if perfect > 0 else None
    return clean(out)


def _solver_versions() -> str:
    out = []
    for pkg in ("pulp", "highspy"):
        try:
            out.append(f"{pkg}={importlib.metadata.version(pkg)}")
        except importlib.metadata.PackageNotFoundError:
            out.append(f"{pkg}=?")
    return ";".join(out)


def scenario_nets(dates: list, bat: Battery) -> np.ndarray:
    """Net ₹ of PeakShift's scenario plan on each date at actual prices, exactly as /api/simulate
    scores it (plans.scenario.net_rs).

    About 1,000 LPs take several seconds, so the result is cached in the temp folder under a hash
    of every input (prices, forecasts, battery) and of the code and solver that compute it: any
    change recomputes. A missing, unreadable or unwritable cache only costs the recompute.
    """
    days, p = _forecast_days(), prices()
    h = hashlib.sha256()
    h.update(repr(sorted(asdict(bat).items())).encode())
    for mod in (_dispatch_mod, _evaluate_mod):
        h.update(Path(mod.__file__).read_bytes().replace(b"\r\n", b"\n"))  # same hash on a CRLF checkout
    h.update(_solver_versions().encode())
    for d in dates:
        h.update(iso(d).encode())
        for k in ("p10", "p50", "p90"):
            h.update(np.ascontiguousarray(days[d][k].to_numpy(dtype=float)).tobytes())
        h.update(np.ascontiguousarray(p.loc[d].to_numpy(dtype=float)).tobytes())
    name = f"scenario_net_{h.hexdigest()[:32]}.npy"
    path = Path(tempfile.gettempdir()) / "peakshift-cache" / name  # scratch copy (/tmp on Vercel)
    for candidate in (PROCESSED / "cache" / name, path):  # shipped copy first (read-only on Vercel)
        try:
            cached = np.load(candidate, allow_pickle=False)
            if cached.shape == (len(dates),) and np.isfinite(cached).all():
                return cached
        except (OSError, ValueError, EOFError):
            pass
    out = np.array([
        schedule_value(scenario_schedule(days[d], bat), p.loc[d].to_numpy(), bat)["net_rs"] for d in dates
    ], dtype=float)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f"{path.stem}.{os.getpid()}.tmp")
        with open(tmp, "wb") as fh:
            np.save(fh, out)
        os.replace(tmp, path)  # atomic: a reader never sees half a file
    except OSError:
        pass
    return out


@lru_cache(maxsize=1)
def game_longrun() -> dict | None:
    """Every forecast day, default battery: how a copier and a noon rule fare against PeakShift.

    The headline captures and perfect daily ₹ come from proof.json. The two human presets are run
    through the simulator and valued with schedule_value at actual prices. The daily head-to-head
    (copier vs PeakShift) re-solves PeakShift's scenario plan for every day, exactly as
    /api/simulate scores it (`scenario_nets`): proof.json's daily series is rounded to whole
    rupees, which would count days where both earn the same as copier wins.
    """
    pr = proof()
    if pr is None:
        return None
    bat = Battery()
    pb = pr.get("meta", {}).get("battery")
    if pb is not None and pb != asdict(bat):
        return None  # proof.json was built for another battery; its numbers would not match
    s, st = pr["series"], pr["strategies"]
    p = prices()
    days = _forecast_days()
    dates = pd.to_datetime(pd.Series(s["date"]))
    keep = np.array([d in p.index and d in days for d in dates])
    dates = list(dates[keep])
    perfect = np.asarray(s["perfect"], dtype=float)[keep]
    actual = p.loc[dates].to_numpy()
    yesterday = np.vstack([days[d]["naive1"].to_numpy() for d in dates])

    noon = simulate_intent(preset_noon_rule(), bat)
    copy_net = np.array([
        schedule_value(simulate_intent(preset_copy_yesterday(yesterday[i], bat), bat), actual[i], bat)["net_rs"]
        for i in range(len(dates))
    ])
    noon_net = np.array([schedule_value(noon, actual[i], bat)["net_rs"] for i in range(len(dates))])
    scen = scenario_nets(dates, bat)

    total = perfect.sum()
    wins = copy_net > scen
    losses = scen > copy_net
    pos = perfect > 0
    return clean({
        "n_days": len(dates),
        "period": [iso(dates[0]), iso(dates[-1])],
        "peakshift": st["scenario"]["capture"],
        "peakshift_ci": st["scenario"]["capture_ci"],
        "yesterday_lp": st["forecast_naive1"]["capture"],
        "fixed_rule": st["naive_rule"]["capture"],
        "copy_yesterday": copy_net.sum() / total,
        "noon_rule": noon_net.sum() / total,
        "copier_wins_share": wins.mean(),
        "copier_win_avg_rs": (copy_net - scen)[wins].mean() if wins.any() else 0.0,
        "peakshift_win_avg_rs": (scen - copy_net)[losses].mean() if losses.any() else 0.0,
        "p10_capture": {
            "peakshift": np.percentile(scen[pos] / perfect[pos], 10),
            "copy_yesterday": np.percentile(copy_net[pos] / perfect[pos], 10),
        },
    })


@app.get("/api/game/{date}")
def game(
    date: str,
    power: float = Query(1.0, gt=0, le=50),
    energy: float = Query(2.0, gt=0, le=200),
    rte: float = Query(0.88, gt=0.5, le=1.0),
    cycles: float = Query(1.0, gt=0, le=3),
    wear: float = Query(500.0, ge=0, le=5000),
):
    """Everything needed to paint a day, and deliberately NOT the day's actual prices.

    A day IEX has not cleared yet (settled: false) is painted the same way, then sealed with
    /api/lock; it can be raced with /api/simulate once its prices are in."""
    d = _parse_day(date)
    actual, fd = _game_day(d)
    bat = _battery(power, energy, rte, cycles, wear)
    yesterday = fd["naive1"].to_numpy()  # actual prices of d-1, PeakShift's information horizon
    cap = caps().get(d, caps().iloc[-1] if actual is None else np.nan)  # an open day keeps the last cap
    n_buy, n_sell = full_power_blocks(bat)
    return clean({
        "date": iso(d),
        "weekday": d.day_name(),
        "settled": actual is not None,
        "clears_at": None if actual is not None else clears_at(d),
        "yesterday_date": iso(d - pd.Timedelta(days=1)),
        "time": [block_time(b) for b in range(96)],
        "yesterday": yesterday,
        "cap": float(cap) if pd.notna(cap) else DEFAULT_CAP,
        "forecast": {k: fd[k].to_numpy() for k in ("p10", "p50", "p90")},
        "battery": asdict(bat),
        "full_power_blocks": {"buy": n_buy, "sell": n_sell},
        "presets": {
            "copy_yesterday": preset_copy_yesterday(yesterday, bat),
            "noon_rule": preset_noon_rule(),
        },
        "range": _game_range(),
        "longrun": game_longrun() if bat == Battery() else None,
    })


class SimulateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: dt.date
    intent: Annotated[list[Literal[-1, 0, 1]], Field(min_length=96, max_length=96)]
    power: float = Field(1.0, gt=0, le=50)
    energy: float = Field(2.0, gt=0, le=200)
    rte: float = Field(0.88, gt=0.5, le=1.0)
    cycles: float = Field(1.0, gt=0, le=3)
    wear: float = Field(500.0, ge=0, le=5000)

    @field_validator("intent", mode="before")
    @classmethod
    def _plain_ints(cls, v):
        # Literal would accept 1.0 and true; the game only ever sends the integers -1, 0, 1.
        if isinstance(v, list) and any(type(x) is not int for x in v):
            raise ValueError("intent entries must be the integers -1, 0 or 1")
        return v


@app.post("/api/simulate")
def simulate(body: SimulateIn):
    """Score a painted day against PeakShift's scenario plan, hindsight and the fixed rule."""
    d = pd.Timestamp(body.date)
    actual, fd = _game_day(d)
    if actual is None:
        raise HTTPException(
            409, f"IEX has not cleared {iso(d)} yet: lock the plan in now and race it once the prices are in"
        )
    bat = _battery(body.power, body.energy, body.rte, body.cycles, body.wear)

    sim = simulate_intent(body.intent, bat)
    cash = net_cash_path(sim, actual, bat)
    clipped = sim["clipped"].tolist()
    you = {
        "intent": sim["intent"].to_numpy(),
        "charge": sim["charge_mw"].to_numpy(),
        "discharge": sim["discharge_mw"].to_numpy(),
        "soc": sim["soc_mwh"].to_numpy(),  # the simulator's own SoC (it can end above the start)
        "clipped": clipped,
        "cash": cash,
        "cum": np.cumsum(cash),
        **schedule_value(sim, actual, bat),
        "leftover_mwh": leftover_mwh(sim, bat),
        "n_clipped": sum(1 for c in clipped if c),
    }
    ref = reference_plans(d, bat)
    plans = {
        "you": you,
        "scenario": plan_payload(ref.scenario, actual, bat),
        "perfect": plan_payload(ref.perfect, actual, bat),
        "naive_rule": plan_payload(ref.naive_rule, actual, bat),
    }
    perfect = plans["perfect"]["net_rs"]
    for v in plans.values():
        v["capture"] = v["net_rs"] / perfect if perfect > 0 else None

    vs = you["net_rs"] - plans["scenario"]["net_rs"]
    band = 0.005 * max(perfect, 0.0)
    outcome = "tie" if abs(vs) <= band else ("win" if vs > 0 else "loss")
    return clean({
        "date": iso(d),
        "weekday": d.day_name(),
        "battery": asdict(bat),
        "time": [block_time(b) for b in range(96)],
        "actual": actual,
        "yesterday": fd["naive1"].to_numpy(),
        "plans": plans,
        "result": {"vs_scenario_rs": vs, "outcome": outcome, "tie_band_rs": band},
    })


def _calls(charge: np.ndarray, discharge: np.ndarray) -> np.ndarray:
    """Per block: 1 sell, -1 buy, 0 idle."""
    net = np.asarray(discharge, dtype=float) - np.asarray(charge, dtype=float)
    return np.where(net > 1e-6, 1, np.where(net < -1e-6, -1, 0))


@app.post("/api/lock")
def lock(body: SimulateIn):
    """Seal a painted plan for a day IEX has not cleared yet, beside PeakShift's plan for it.

    Nothing is scored, because nobody knows the day's prices yet, PeakShift included. Once the
    prices are in (scripts/refresh_live.py), /api/simulate races the same painted plan."""
    d = pd.Timestamp(body.date)
    actual, fd = _game_day(d)
    if actual is not None:
        raise HTTPException(409, f"{iso(d)} has already cleared: run it to race on the real prices")
    bat = _battery(body.power, body.energy, body.rte, body.cycles, body.wear)
    sim = simulate_intent(body.intent, bat)
    ps = scenario_schedule(fd, bat)
    yc, yd = sim["charge_mw"].to_numpy(), sim["discharge_mw"].to_numpy()
    pc, pdis = ps["charge_mw"].to_numpy(), ps["discharge_mw"].to_numpy()
    clipped = sim["clipped"].tolist()
    return clean({
        "date": iso(d),
        "weekday": d.day_name(),
        "settled": False,
        "clears_at": clears_at(d),
        "battery": asdict(bat),
        "time": [block_time(b) for b in range(96)],
        "yesterday": fd["naive1"].to_numpy(),
        "forecast": {k: fd[k].to_numpy() for k in ("p10", "p50", "p90")},
        "plans": {
            "you": {
                "intent": sim["intent"].to_numpy(), "charge": yc, "discharge": yd,
                "soc": sim["soc_mwh"].to_numpy(), "clipped": clipped,
                "leftover_mwh": leftover_mwh(sim, bat), "n_clipped": sum(1 for c in clipped if c),
                "mwh_charged": float(yc.sum() * DT), "mwh_discharged": float(yd.sum() * DT),
            },
            "scenario": {
                "charge": pc, "discharge": pdis, "soc": soc_path(pc, pdis, bat),
                "mwh_charged": float(pc.sum() * DT), "mwh_discharged": float(pdis.sum() * DT),
            },
        },
        "agree_blocks": int((_calls(yc, yd) == _calls(pc, pdis)).sum()),
    })


@lru_cache(maxsize=1)
def _market() -> dict:
    df = load_prices("dam").copy()
    df["hour"] = df["block"] // 4
    df["month"] = pd.to_datetime(df["date"]).dt.to_period("M").astype(str)
    hm = df.pivot_table(index="month", columns="hour", values="mcp", aggfunc="mean")
    at_cap = float((df["mcp"] >= df["cap"] - 1e-6).mean()) if "cap" in df else None
    return clean({"months": list(hm.index), "hours": list(range(24)), "values": hm.to_numpy(), "share_at_cap": at_cap})


@app.get("/api/market")
def market():
    """Mean price by month × hour (heatmap) and the share of blocks at the cap."""
    return _market()


@app.get("/api/proof")
def get_proof():
    p = proof()
    if p is None:
        raise HTTPException(503, "proof.json not built yet: run scripts/export_proof.py")
    return p


class ProjectIn(BaseModel):
    power_mw: float = 1.0
    energy_mwh: float = 2.0
    capex_rs_per_mwh: float = 0.75e7
    vgf_rs_per_mwh: float = 0.0
    merchant_rs_per_mw_year: float = 30e5
    tender_rs_per_mw_month: float = 2.3e5
    contracted_share: float = 0.5
    om_pct_capex: float = 0.02
    merchant_decline: float = 0.03
    life_years: int = 12
    discount_rate: float = 0.11


@app.post("/api/finance")
def post_finance(body: ProjectIn):
    names = {f.name for f in fields(finance.Project)}
    proj = finance.Project(**{k: v for k, v in body.model_dump().items() if k in names})
    mixes = {
        "merchant": replace(proj, contracted_share=0.0),
        "tender": replace(proj, contracted_share=1.0),
        "hybrid": proj,
    }
    result = {}
    for k, pj in mixes.items():
        result[k] = {
            **finance.evaluate(pj),
            "contracted_share": pj.contracted_share,
            "breakeven_capex": finance.breakeven_capex(pj),
            "cashflows": finance.cashflows(pj).to_dict(orient="list"),
        }
    return clean({"mixes": result, "tornado": finance.tornado(proj).to_dict(orient="records")})


# ---------- static site (built React app) ----------
NOT_FOUND = {"detail": "Not found"}

if DIST.exists() and not ON_VERCEL:  # on Vercel the CDN serves the site
    if (DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.lower() == "api" or path.lower().startswith("api/"):
            return JSONResponse(NOT_FOUND, status_code=404)  # unknown API paths never get HTML
        root = DIST.resolve()
        index = root / "index.html"
        if path:
            f = (root / path).resolve()
            if not f.is_relative_to(root):
                return JSONResponse(NOT_FOUND, status_code=404)  # refuse anything outside dist
            if f.is_file() and f != index:
                return FileResponse(f)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


_B0 = Battery()
_DEFAULT_KW = {"power": _B0.power_mw, "energy": _B0.energy_mwh, "rte": _B0.rte,
               "cycles": _B0.cycles_per_day, "wear": _B0.deg_cost_rs_per_mwh}


@app.on_event("startup")
def _warm() -> None:
    """Load data, the market heatmap, the long-run game stats (several seconds on the very first
    run, then cached on disk) and the demo day once, so the first demo click is instant."""
    if ON_VERCEL:
        return  # lazy on Vercel: a cold start pays only for the request in hand
    prices(); forecasts(); _forecast_days(); caps(); _market(); game_longrun()
    day(DEMO_DAY, **_DEFAULT_KW)
    game(DEMO_DAY, **_DEFAULT_KW)
