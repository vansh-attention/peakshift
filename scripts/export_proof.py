"""Build data/processed/proof.json: every number the Proof and How-it-thinks screens show.

Run:  PYTHONPATH=src .venv/Scripts/python.exe scripts/export_proof.py
"""

from __future__ import annotations

import json
import math
import time
from datetime import datetime

import lightgbm as lgb
import numpy as np
import pandas as pd

from peakshift.backtest import day_matrix, load_prices
from peakshift.data.build import PROCESSED
from peakshift.evaluate import (backtest_strategies, block_bootstrap_idx, capture_ci, diebold_mariano,
                                forecast_metrics, mean_ci, rank_metrics, season)
from peakshift.forecast import FEATURES, make_features
from peakshift.optimize.dispatch import Battery, optimise_day, schedule_value

GROUPS = {
    "Yesterday & last-week prices (lags)": ["lag1", "lag2", "lag7", "lag1_mean", "lag1_max", "lag1_min"],
    "7-day block statistics": ["blk_mean7", "blk_std7", "blk_max7"],
    "Calendar": ["dow", "month", "weekend", "doy_sin", "doy_cos"],
    "Price-cap regime": ["cap"],
}
LABELS = {
    "block": "Time of day (block)", "dow": "Day of week", "month": "Month", "weekend": "Weekend",
    "doy_sin": "Season (sin)", "doy_cos": "Season (cos)", "lag1": "Same block yesterday",
    "lag2": "Same block 2 days ago", "lag7": "Same block last week", "lag1_mean": "Yesterday's mean",
    "lag1_max": "Yesterday's max", "lag1_min": "Yesterday's min", "blk_mean7": "7-day block mean",
    "blk_std7": "7-day block volatility", "blk_max7": "7-day block max", "cap": "Price cap",
}


def clean(x):
    if isinstance(x, dict): return {str(k): clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)): return [clean(v) for v in x]
    if isinstance(x, (np.floating, float)):
        f = float(x); return None if math.isnan(f) or math.isinf(f) else f
    if isinstance(x, (np.integer,)): return int(x)
    if isinstance(x, (np.bool_,)): return bool(x)
    if isinstance(x, pd.Timestamp): return x.date().isoformat()
    return x


def ablation(prices: pd.DataFrame, bat: Battery, split="2025-10-01") -> tuple[list, list]:
    df = load_prices("dam")
    feats = make_features(day_matrix(df), df.groupby("date")["cap"].max())
    tr, te = feats[feats["date"] < split], feats[feats["date"] >= split]
    days = [d for d, g in te.groupby("date") if len(g) == 96]
    te = te[te["date"].isin(days)]
    perfect = sum(schedule_value(optimise_day(prices.loc[d].to_numpy(), bat), prices.loc[d].to_numpy(), bat)["net_rs"] for d in days)
    rows, importance = [], []
    for name, drop in [("All features", [])] + [(f"Without {g}", cols) for g, cols in GROUPS.items()]:
        use = [f for f in FEATURES if f not in drop]
        m = lgb.LGBMRegressor(objective="quantile", alpha=0.5, n_estimators=300, learning_rate=0.05, num_leaves=63,
                              min_child_samples=50, subsample=0.8, subsample_freq=1, colsample_bytree=0.8, verbose=-1)
        m.fit(tr[use], tr["y"])
        pred = te[["date", "block", "y"]].assign(p=m.predict(te[use]))
        earned = 0.0
        for d, g in pred.groupby("date"):
            a = prices.loc[d].to_numpy()
            earned += schedule_value(optimise_day(g.sort_values("block")["p"].to_numpy(), bat), a, bat)["net_rs"]
        rows.append({"model": name, "mae": float((pred["p"] - pred["y"]).abs().mean()), "capture": earned / perfect})
        if not drop:
            gain = m.booster_.feature_importance("gain")
            tot = gain.sum()
            importance = sorted([{"feature": LABELS[f], "share": float(g / tot)} for f, g in zip(use, gain)], key=lambda r: -r["share"])
        print(f"  ablation {name}: MAE {rows[-1]['mae']:.0f}, capture {rows[-1]['capture']:.3f}", flush=True)
    return rows, importance


def main():
    t0 = time.time()
    bat = Battery()
    prices = day_matrix(load_prices("dam"))
    fc = pd.read_parquet(PROCESSED / "forecast_dam.parquet")
    fc["date"] = pd.to_datetime(fc["date"])

    print("backtesting strategies…", flush=True)
    bt = backtest_strategies(prices, fc, bat)
    n = len(bt)
    idx = block_bootstrap_idx(n)
    perfect = bt["perfect"].to_numpy()
    names = {"perfect": "Perfect hindsight", "forecast_lgbm": "Median forecast (LightGBM P50 → LP)",
             "scenario": "PeakShift scenario plan (P10/P50/P90 → LP)", "forecast_naive1": "Yesterday's prices → LP",
             "naive_rule": "Fixed-hours rule (11–15 / 18–22)"}
    strategies = {}
    for k, label in names.items():
        x = bt[k].to_numpy()
        cap, lo, hi = capture_ci(x, perfect, idx)
        m, mlo, mhi = mean_ci(x, idx)
        strategies[k] = {"label": label, "total_rs": float(x.sum()), "capture": cap, "capture_ci": [lo, hi],
                         "rs_per_mw_year": m * 365 / bat.power_mw, "rs_per_mw_year_ci": [mlo * 365, mhi * 365]}
    diff = (bt["forecast_lgbm"] - bt["naive_rule"]).to_numpy()
    dmean, dlo, dhi = mean_ci(diff, idx)
    diff_y = (bt["forecast_lgbm"] - bt["forecast_naive1"]).to_numpy()
    ymean, ylo, yhi = mean_ci(diff_y, idx)

    daily = bt.reset_index()
    series = {"date": [d.date().isoformat() for d in daily["date"]]}
    for k in names:
        series[k] = daily[k].round(0).tolist()
        series[f"cum_{k}"] = daily[k].cumsum().round(0).tolist()

    regimes = []
    bt2 = bt.assign(season=[season(d.month) for d in bt.index])
    fcm = fc.assign(err=(fc["p50"] - fc["y"]).abs(), cap_day=fc["date"].map(bt["cap_day"]))
    for label, mask in [("Days that hit the price cap", bt2["cap_day"]), ("Days below the cap", ~bt2["cap_day"])] + \
                       [(s, bt2["season"] == s) for s in ["Summer (Mar–May)", "Monsoon (Jun–Sep)", "Post-monsoon (Oct–Nov)", "Winter (Dec–Feb)"]]:
        sub = bt2[mask]
        if len(sub) == 0: continue
        regimes.append({"regime": label, "days": int(len(sub)),
                        "capture_lgbm": float(sub["forecast_lgbm"].sum() / sub["perfect"].sum()),
                        "capture_naive1": float(sub["forecast_naive1"].sum() / sub["perfect"].sum()),
                        "capture_rule": float(sub["naive_rule"].sum() / sub["perfect"].sum()),
                        "mae_lgbm": float(fcm[fcm["date"].isin(sub.index)]["err"].mean())})

    print("forecast + rank metrics…", flush=True)
    fmetrics = forecast_metrics(fc)
    ranks = rank_metrics(fc)
    dmf = fc.assign(e_l=(fc["p50"] - fc["y"]).abs(), e_1=(fc["naive1"] - fc["y"]).abs(), e_7=(fc["naive7"] - fc["y"]).abs()).groupby("date")[["e_l", "e_1", "e_7"]].mean()
    dm = {"lgbm_vs_naive1": diebold_mariano(dmf["e_l"], dmf["e_1"]), "lgbm_vs_naive7": diebold_mariano(dmf["e_l"], dmf["e_7"])}

    print("ablation + importance…", flush=True)
    abl, imp = ablation(prices, bat)

    lg, sc, y1, rule = (strategies[k]["capture"] for k in ("forecast_lgbm", "scenario", "forecast_naive1", "naive_rule"))
    proof = {
        "meta": {"period": [series["date"][0], series["date"][-1]], "n_days": n, "battery": bat.__dict__,
                 "generated_at": datetime.now().isoformat(timespec="seconds"), "runtime_s": None,
                 "bootstrap": "moving-block, 7-day blocks, 2,000 resamples, 95% percentile intervals"},
        "strategies": strategies,
        "paired": {"vs_rule": {"mean_rs_per_day": dmean, "ci": [dlo, dhi], "share_days_better": float((diff > 0).mean())},
                   "vs_yesterday": {"mean_rs_per_day": ymean, "ci": [ylo, yhi], "share_days_better": float((diff_y > 0).mean())}},
        "series": series,
        "forecast_metrics": fmetrics,
        "rank_metrics": ranks,
        "dm_tests": dm,
        "regimes": regimes,
        "feature_importance": imp,
        "ablation": {"split": "train before 1 Oct 2025, test 1 Oct 2025 → 3 Dec 2026 (single fit, P50, 300 trees)", "rows": abl},
        "notes": [
            f"Planning on yesterday's prices already captures {y1:.1%} of the hindsight profit: most of the value comes from the optimiser timing the day's shape. LightGBM adds {(lg - y1) * 100:.1f} points on top.",
            "The LP only needs the ranking of blocks (which are cheapest, which dearest), not exact levels; rank metrics measure that directly.",
            f"The scenario plan (expected price over P10/P50/P90, weights 0.3/0.4/0.3 fixed in advance, not tuned on the test days) captures {sc:.1%} vs {lg:.1%} for the median-only plan. Price risk is skewed towards the cap, so planning on the expected price rather than the median picks better evening blocks.",
            "Rank hit rates on the 8 dearest blocks are depressed on cap days, where many blocks tie at ₹10,000; the optimiser is indifferent among tied blocks, so those misses cost nothing.",
            "Price-taker assumption: a 1 MW battery is tiny against several GW cleared per block, so its trades don't move the price.",
            f"The fixed-hours rule captures only {rule:.1%}: the cheapest and dearest hours move with season and solar output.",
        ],
    }
    proof["meta"]["runtime_s"] = round(time.time() - t0, 1)
    (PROCESSED / "proof.json").write_text(json.dumps(clean(proof), ensure_ascii=False), encoding="utf-8")
    print(f"wrote proof.json in {proof['meta']['runtime_s']} s")
    for k, s in strategies.items():
        print(f"  {k:16s} capture {s['capture']:.3f} [{s['capture_ci'][0]:.3f}, {s['capture_ci'][1]:.3f}]  ₹/MW-yr {s['rs_per_mw_year']/1e5:.1f} lakh")
    print("  DM", dm); print("  ranks", ranks)


if __name__ == "__main__":
    main()
