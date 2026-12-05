"""Decision-focused evaluation: does the forecast make the battery money, and is the gain real?

Everything here is valued at ACTUAL clearing prices. Statistical tools:
- moving-block bootstrap (7-day blocks) for confidence intervals on capture ratio and ₹/MW-year
- Diebold-Mariano test (absolute-error loss, Newey-West variance) for forecast accuracy
- rank metrics: the LP only needs to know WHICH blocks are cheap/dear, so we measure ranking
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

from peakshift.optimize.dispatch import Battery, naive_schedule, optimise_day, schedule_value

SCENARIO_WEIGHTS = {"p10": 0.3, "p50": 0.4, "p90": 0.3}


def scenario_prices(p10, p50, p90, w=SCENARIO_WEIGHTS) -> np.ndarray:
    """One shared schedule maximising EXPECTED profit over the three quantile scenarios.

    The LP objective is linear in price, so maximising the weighted average of the three
    scenario profits is exactly optimising on the weighted-average price. It differs from the
    P50 plan whenever the forecast distribution is skewed (e.g. towards the price cap).
    """
    return w["p10"] * np.asarray(p10) + w["p50"] * np.asarray(p50) + w["p90"] * np.asarray(p90)


def backtest_strategies(prices: pd.DataFrame, fc: pd.DataFrame, battery: Battery = Battery()) -> pd.DataFrame:
    """Daily ₹ (net of wear) for every strategy on every out-of-sample day with a full forecast."""
    naive = naive_schedule(battery)
    rows = []
    for d, g in fc.groupby("date"):
        if len(g) != 96 or d not in prices.index:
            continue
        g = g.sort_values("block")
        a = prices.loc[d].to_numpy()
        val = lambda p: schedule_value(optimise_day(p, battery), a, battery)["net_rs"]
        rows.append({
            "date": d,
            "perfect": val(a),
            "forecast_lgbm": val(g["p50"].to_numpy()),
            "scenario": val(scenario_prices(g["p10"], g["p50"], g["p90"])),
            "forecast_naive1": val(g["naive1"].to_numpy()),
            "naive_rule": schedule_value(naive, a, battery)["net_rs"],
            "cap_day": bool((a >= g["cap"].iloc[0] - 1e-6).any()),
        })
    return pd.DataFrame(rows).set_index("date")


def block_bootstrap_idx(n: int, block: int = 7, reps: int = 2000, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    nb = math.ceil(n / block)
    starts = rng.integers(0, n - block + 1, size=(reps, nb))
    idx = (starts[:, :, None] + np.arange(block)[None, None, :]).reshape(reps, -1)[:, :n]
    return idx


def capture_ci(strat: np.ndarray, perfect: np.ndarray, idx: np.ndarray) -> tuple[float, float, float]:
    point = strat.sum() / perfect.sum()
    boot = strat[idx].sum(axis=1) / perfect[idx].sum(axis=1)
    lo, hi = np.percentile(boot, [2.5, 97.5])
    return float(point), float(lo), float(hi)


def mean_ci(x: np.ndarray, idx: np.ndarray) -> tuple[float, float, float]:
    boot = x[idx].mean(axis=1)
    lo, hi = np.percentile(boot, [2.5, 97.5])
    return float(x.mean()), float(lo), float(hi)


def diebold_mariano(e1: np.ndarray, e2: np.ndarray, lags: int = 7) -> dict:
    """DM test on a DAILY series of mean absolute errors (model 1 minus model 2).
    Negative statistic: model 1 has lower loss. Newey-West HAC variance with `lags` lags."""
    d = np.asarray(e1) - np.asarray(e2)
    n = len(d)
    dc = d - d.mean()
    gamma0 = np.dot(dc, dc) / n
    var = gamma0
    for k in range(1, lags + 1):
        g = np.dot(dc[k:], dc[:-k]) / n
        var += 2 * (1 - k / (lags + 1)) * g
    if var <= 0:
        return {"stat": 0.0, "p_value": 1.0, "mean_loss_diff": float(d.mean()), "n_days": n}
    stat = d.mean() / math.sqrt(var / n)
    from scipy import stats  # lazy: the API never calls this, and scipy costs ~1.3 s of import
    p = 2 * (1 - stats.norm.cdf(abs(stat)))
    return {"stat": float(stat), "p_value": float(p), "mean_loss_diff": float(d.mean()), "n_days": n}


def rank_metrics(fc: pd.DataFrame, cols=("p50", "naive1", "naive7"), k: int = 8) -> dict:
    """Per day: Spearman(forecast, actual) and overlap of the k cheapest / k dearest blocks."""
    from scipy import stats  # lazy, as in diebold_mariano
    out = {c: {"spearman": [], "top_hit": [], "bottom_hit": []} for c in cols}
    for _, g in fc.groupby("date"):
        if len(g) != 96:
            continue
        y = g["y"].to_numpy()
        top = set(np.argsort(-y)[:k]); bot = set(np.argsort(y)[:k])
        for c in cols:
            f = g[c].to_numpy()
            rho = stats.spearmanr(f, y).statistic
            out[c]["spearman"].append(0.0 if np.isnan(rho) else rho)
            out[c]["top_hit"].append(len(top & set(np.argsort(-f)[:k])) / k)
            out[c]["bottom_hit"].append(len(bot & set(np.argsort(f)[:k])) / k)
    return {c: {m: float(np.mean(v)) for m, v in d.items()} for c, d in out.items()}


def forecast_metrics(fc: pd.DataFrame) -> dict:
    y = fc["y"].to_numpy()

    def pin(q, a):
        e = y - fc[q].to_numpy()
        return float(np.mean(np.maximum(a * e, (a - 1) * e)))

    pins = {"p10": pin("p10", 0.1), "p50": pin("p50", 0.5), "p90": pin("p90", 0.9)}
    out = {}
    for name, col in [("naive1", "naive1"), ("naive7", "naive7"), ("lgbm_p50", "p50")]:
        e = fc[col].to_numpy() - y
        out[name] = {"mae": float(np.abs(e).mean()), "rmse": float(np.sqrt((e ** 2).mean()))}
    out["lgbm_p50"].update({
        "pinball_mean": float(np.mean(list(pins.values()))), "pinball": pins,
        # CRPS ≈ 2 × mean pinball over quantile levels; with only 3 levels this is a coarse approximation.
        "crps_approx": float(2 * np.mean(list(pins.values()))),
        "coverage_raw": float(((y >= fc["p10"]) & (y <= fc["p90"])).mean()),
        "coverage_conformal": float(((y >= fc["lo80"]) & (y <= fc["hi80"])).mean()),
        "width_raw": float((fc["p90"] - fc["p10"]).mean()),
        "width_conformal": float((fc["hi80"] - fc["lo80"]).mean()),
    })
    return out


def season(month: int) -> str:
    if month in (3, 4, 5): return "Summer (Mar–May)"
    if month in (6, 7, 8, 9): return "Monsoon (Jun–Sep)"
    if month in (10, 11): return "Post-monsoon (Oct–Nov)"
    return "Winter (Dec–Feb)"
