"""Day-ahead price forecasts for all 96 blocks of each delivery day.

Timing: IEX clears day D on the morning of D-1, when every price up to day D-1 is known
(day D-1 itself was cleared on D-2). So features for day D use prices up to D-1 only.

Models
- naive1: same block yesterday; naive7: same block a week ago
- LightGBM quantile regression (P10, P50, P90), retrained every month on all earlier data
- Conformalised quantile regression (CQR): widen/narrow the P10-P90 band by the empirical
  correction from the previous 60 days of out-of-sample errors, targeting 80% coverage.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import lightgbm as lgb

from peakshift.backtest import day_matrix, load_prices
from peakshift.data.build import PROCESSED

QUANTILES = {"p10": 0.1, "p50": 0.5, "p90": 0.9}
FEATURES = [
    "block", "dow", "month", "weekend", "doy_sin", "doy_cos",
    "lag1", "lag2", "lag7", "lag1_mean", "lag1_max", "lag1_min",
    "blk_mean7", "blk_std7", "blk_max7", "cap",
]


def make_features(mat: pd.DataFrame, cap: pd.Series, keep_unknown: bool = False) -> pd.DataFrame:
    """Long table: one row per (delivery date, block) with features known by D-1.

    keep_unknown keeps rows whose target price is not known yet (a day IEX has not cleared), so
    they can be forecast; by default those rows are dropped like any other gap."""
    full = mat.reindex(pd.date_range(mat.index.min(), mat.index.max(), freq="D"))  # calendar days, gaps = NaN
    lag = {k: full.shift(k) for k in (1, 2, 7)}
    roll = full.shift(1).rolling(7, min_periods=5)
    rmean, rstd, rmax = roll.mean(), roll.std(), roll.max()
    parts = []
    for b in range(96):
        f = pd.DataFrame(index=full.index)
        f["block"] = b
        f["y"] = full[b]
        f["lag1"], f["lag2"], f["lag7"] = lag[1][b], lag[2][b], lag[7][b]
        f["blk_mean7"], f["blk_std7"], f["blk_max7"] = rmean[b], rstd[b], rmax[b]
        parts.append(f)
    long = pd.concat(parts).rename_axis("date").reset_index()
    prev = full.shift(1)
    daily = pd.DataFrame({"lag1_mean": prev.mean(axis=1), "lag1_max": prev.max(axis=1), "lag1_min": prev.min(axis=1)})
    long = long.merge(daily, left_on="date", right_index=True)
    capd = cap.reindex(full.index).ffill().shift(1).rename("cap")
    long = long.merge(capd, left_on="date", right_index=True)
    d = long["date"]
    long["dow"] = d.dt.dayofweek
    long["month"] = d.dt.month
    long["weekend"] = (long["dow"] >= 5).astype(int)
    doy = d.dt.dayofyear / 365.25 * 2 * np.pi
    long["doy_sin"], long["doy_cos"] = np.sin(doy), np.cos(doy)
    need = ["lag1", "lag2", "lag7", "blk_mean7", "cap"] + ([] if keep_unknown else ["y"])
    long = long.dropna(subset=need)
    return long.sort_values(["date", "block"]).reset_index(drop=True)


def _fit_predict(train: pd.DataFrame, test: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=test.index)
    for name, a in QUANTILES.items():
        model = lgb.LGBMRegressor(
            objective="quantile", alpha=a, n_estimators=400, learning_rate=0.05,
            num_leaves=63, min_child_samples=50, subsample=0.8, subsample_freq=1,
            colsample_bytree=0.8, verbose=-1,
        )
        model.fit(train[FEATURES], train["y"])
        out[name] = model.predict(test[FEATURES])
    return out


def rolling_forecasts(start="2024-04-01", calib_days: int = 60, target: float = 0.8) -> pd.DataFrame:
    df = load_prices("dam")
    mat = day_matrix(df)
    cap = df.groupby("date")["cap"].max()
    feats = make_features(mat, cap)
    months = pd.date_range(pd.Timestamp(start), feats["date"].max(), freq="MS")
    preds = []
    for m in months:
        nxt = m + pd.offsets.MonthBegin(1)
        train = feats[feats["date"] < m]
        test = feats[(feats["date"] >= m) & (feats["date"] < nxt)]
        if test.empty:
            continue
        p = _fit_predict(train, test)
        preds.append(pd.concat([test[["date", "block", "y", "lag1", "lag7", "cap"]], p], axis=1))
        print(f"forecast {m:%Y-%m}: {test['date'].nunique()} days", flush=True)
    fc = pd.concat(preds, ignore_index=True)
    fc = fc.rename(columns={"lag1": "naive1", "lag7": "naive7"})
    # Keep quantiles ordered and inside the market's price range
    q = np.sort(fc[["p10", "p50", "p90"]].to_numpy(), axis=1)
    q = np.clip(q, 0, fc["cap"].to_numpy()[:, None])
    fc[["p10", "p50", "p90"]] = q
    return conformalise(fc, calib_days, target)


def conformalise(fc: pd.DataFrame, calib_days: int = 60, target: float = 0.8) -> pd.DataFrame:
    """CQR with a rolling calibration window of earlier out-of-sample days."""
    fc = fc.sort_values(["date", "block"]).reset_index(drop=True)
    score = np.maximum(fc["p10"] - fc["y"], fc["y"] - fc["p90"]).to_numpy()
    day_idx = fc.groupby("date").indices
    days = sorted(day_idx)
    corr = {}
    for i, d in enumerate(days):
        window = days[max(0, i - calib_days): i]
        if len(window) < 20:
            corr[d] = 0.0
            continue
        s = np.concatenate([score[day_idx[w]] for w in window])
        n = len(s)
        corr[d] = float(np.quantile(s, min(1.0, np.ceil((n + 1) * target) / n)))
    c = fc["date"].map(corr)
    fc["lo80"] = np.clip(fc["p10"] - c, 0, fc["cap"])
    fc["hi80"] = np.clip(fc["p90"] + c, 0, fc["cap"])
    return fc


def metrics(fc: pd.DataFrame) -> pd.DataFrame:
    y = fc["y"]

    def pinball(q, a):
        e = y - q
        return float(np.mean(np.maximum(a * e, (a - 1) * e)))

    rows = {
        "Naive: same block yesterday": {"MAE (₹/MWh)": (fc["naive1"] - y).abs().mean()},
        "Naive: same block last week": {"MAE (₹/MWh)": (fc["naive7"] - y).abs().mean()},
        "LightGBM quantile (P50)": {
            "MAE (₹/MWh)": (fc["p50"] - y).abs().mean(),
            "Avg pinball loss": np.mean([pinball(fc[k], a) for k, a in QUANTILES.items()]),
            "80% band coverage, raw": ((y >= fc["p10"]) & (y <= fc["p90"])).mean(),
            "80% band coverage, conformal": ((y >= fc["lo80"]) & (y <= fc["hi80"])).mean(),
        },
    }
    return pd.DataFrame(rows).T


LIVE_PATH = PROCESSED / "forecast_live.parquet"
LIVE_COLS = ["date", "block", "y", "naive1", "naive7", "cap", "p10", "p50", "p90", "lo80", "hi80", "trained_to"]


def _band_correction(scored: pd.DataFrame, before: pd.Timestamp, calib_days: int, target: float) -> float:
    """The conformal widening for a new day: the same CQR quantile as conformalise(), taken over the
    last calib_days out-of-sample days before `before` that have a known price."""
    s = scored[(scored["date"] < before) & scored["y"].notna()]
    days = sorted(s["date"].unique())[-calib_days:]
    s = s[s["date"].isin(days)]
    if len(days) < 20:
        return 0.0
    score = np.maximum(s["p10"] - s["y"], s["y"] - s["p90"]).to_numpy()
    n = len(score)
    return float(np.quantile(score, min(1.0, np.ceil((n + 1) * target) / n)))


def live_forecasts(calib_days: int = 60, target: float = 0.8) -> pd.DataFrame:
    """Forecasts for the days after the backtest file (forecast_dam.parquet): every day whose
    day-before prices are known, up to and including the first day IEX has not cleared yet.

    No look-ahead: one model set is trained on all prices before the first new day, and each day's
    features use prices up to its day before only. Rows already in forecast_live.parquet are kept
    as they are, so a plan made for a day never changes once that day's prices arrive."""
    df = load_prices("dam")
    mat = day_matrix(df)
    cap = df.groupby("date")["cap"].max()
    back = pd.read_parquet(PROCESSED / "forecast_dam.parquet")
    back["date"] = pd.to_datetime(back["date"])
    old = pd.read_parquet(LIVE_PATH) if LIVE_PATH.exists() else pd.DataFrame(columns=LIVE_COLS)
    if len(old):
        old["date"] = pd.to_datetime(old["date"])
    have = set(back["date"]) | set(old["date"])
    one = pd.Timedelta(days=1)
    open_day = mat.index.max() + one  # the first day IEX has not cleared
    targets = [d for d in pd.date_range(back["date"].max() + one, open_day, freq="D") if d not in have]
    if not targets:
        return old
    ext = mat.reindex(mat.index.union(pd.DatetimeIndex([open_day])))  # an empty row for the open day
    feats = make_features(ext, cap, keep_unknown=True)
    first = min(targets)
    train = feats[(feats["date"] < first) & feats["y"].notna()]
    test = feats[feats["date"].isin(targets)]
    test = test[test.groupby("date")["block"].transform("size") == 96]  # whole days only
    if test.empty:
        return old
    p = _fit_predict(train, test)
    new = pd.concat([test[["date", "block", "y", "lag1", "lag7", "cap"]], p], axis=1)
    new = new.rename(columns={"lag1": "naive1", "lag7": "naive7"})
    q = np.sort(new[["p10", "p50", "p90"]].to_numpy(), axis=1)
    new[["p10", "p50", "p90"]] = np.clip(q, 0, new["cap"].to_numpy()[:, None])
    corr = _band_correction(pd.concat([back, old], ignore_index=True), first, calib_days, target)
    new["lo80"] = np.clip(new["p10"] - corr, 0, new["cap"])
    new["hi80"] = np.clip(new["p90"] + corr, 0, new["cap"])
    new["trained_to"] = (first - one).date().isoformat()
    out = pd.concat([old, new[LIVE_COLS]], ignore_index=True) if len(old) else new[LIVE_COLS]
    out = out.sort_values(["date", "block"]).reset_index(drop=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    out.to_parquet(LIVE_PATH, index=False)
    return out


def build(start="2024-04-01") -> pd.DataFrame:
    fc = rolling_forecasts(start)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    fc.to_parquet(PROCESSED / "forecast_dam.parquet", index=False)
    return fc


if __name__ == "__main__":
    out = build()
    print(metrics(out).round(3).to_string())
