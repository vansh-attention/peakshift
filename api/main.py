"""PeakShift web API: a thin layer over src/peakshift (no model logic lives here).

Run:  PYTHONPATH=src .venv/Scripts/python -m uvicorn api.main:app --port 8000
"""

from __future__ import annotations

import json
import math
from dataclasses import asdict, fields, replace
from functools import lru_cache

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from peakshift import finance
from peakshift.backtest import day_matrix, load_prices
from peakshift.data.build import PROCESSED, ROOT
from peakshift.evaluate import scenario_prices
from peakshift.optimize.dispatch import DT, Battery, naive_schedule, optimise_day, schedule_value

# Telemetry off: the installed opentelemetry-api is older than FastAPI expects, and we need none.
app = FastAPI(title="PeakShift API", telemetry={"tracing": False, "metrics": False, "logs": False, "auto_configure": False})
DIST = ROOT / "web" / "dist"


# ---------- cached data ----------
@lru_cache(maxsize=1)
def prices() -> pd.DataFrame:
    return day_matrix(load_prices("dam"))


@lru_cache(maxsize=1)
def forecasts() -> pd.DataFrame:
    fc = pd.read_parquet(PROCESSED / "forecast_dam.parquet")
    fc["date"] = pd.to_datetime(fc["date"])
    return fc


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


# ---------- endpoints ----------
@app.get("/api/meta")
def meta():
    fc = forecasts()
    p = prices()
    return clean({
        "forecast_start": fc["date"].min().date().isoformat(),
        "forecast_end": fc["date"].max().date().isoformat(),
        "data_start": p.index.min().date().isoformat(),
        "data_end": p.index.max().date().isoformat(),
        "n_days": int(len(p)),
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
    bat = Battery(power_mw=power, energy_mwh=energy, rte=rte, cycles_per_day=cycles, deg_cost_rs_per_mwh=wear)
    actual = p.loc[d].to_numpy()

    f = forecasts()
    fd = f[f["date"] == d].sort_values("block")
    has_fc = len(fd) == 96

    def plan(sched: pd.DataFrame) -> dict:
        c = sched["charge_mw"].to_numpy()
        dis = sched["discharge_mw"].to_numpy()
        v = schedule_value(sched, actual, bat)
        return {"charge": c, "discharge": dis, "soc": soc_path(c, dis, bat), **v}

    out = {
        "date": d.date().isoformat(),
        "battery": asdict(bat),
        "time": [block_time(b) for b in range(96)],
        "actual": actual,
        "has_forecast": has_fc,
        "plans": {
            "perfect": plan(optimise_day(actual, bat)),
            "naive_rule": plan(naive_schedule(bat)),
        },
    }
    if has_fc:
        for col in ["p10", "p50", "p90", "lo80", "hi80", "naive1"]:
            out[col] = fd[col].to_numpy()
        out["plans"]["scenario"] = plan(optimise_day(scenario_prices(fd["p10"], fd["p50"], fd["p90"]), bat))
        out["plans"]["forecast"] = plan(optimise_day(fd["p50"].to_numpy(), bat))
        out["plans"]["yesterday"] = plan(optimise_day(fd["naive1"].to_numpy(), bat))
    perfect = out["plans"]["perfect"]["net_rs"]
    for v in out["plans"].values():
        v["capture"] = v["net_rs"] / perfect if perfect > 0 else None
    return clean(out)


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
if DIST.exists():
    if (DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(DIST / "index.html")


@app.on_event("startup")
def _warm() -> None:
    """Load parquet files and the market heatmap once, so the first demo click is instant."""
    prices(); forecasts(); _market()
