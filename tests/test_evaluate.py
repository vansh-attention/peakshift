import json

import numpy as np
import pandas as pd

from peakshift.data.build import PROCESSED
from peakshift.evaluate import block_bootstrap_idx, capture_ci, diebold_mariano, rank_metrics, scenario_prices
from peakshift.forecast import make_features


def test_bootstrap_ci_brackets_point():
    rng = np.random.default_rng(0)
    perfect = rng.uniform(5000, 15000, 300)
    strat = perfect * rng.uniform(0.85, 1.0, 300)
    p, lo, hi = capture_ci(strat, perfect, block_bootstrap_idx(300, reps=500))
    assert lo <= p <= hi and 0.85 < p < 1.0


def test_rank_hit_rate_perfect_forecast():
    d = pd.date_range("2025-01-01", periods=3)
    rows = [{"date": day, "block": b, "y": float(np.sin(b / 10) * 1000 + b), "naive1": 0.0, "naive7": 0.0}
            for day in d for b in range(96)]
    fc = pd.DataFrame(rows); fc["p50"] = fc["y"]
    r = rank_metrics(fc)
    assert r["p50"]["top_hit"] == 1.0 and r["p50"]["bottom_hit"] == 1.0 and r["p50"]["spearman"] > 0.999


def test_dm_identical_errors_is_null():
    e = np.random.default_rng(1).uniform(0, 1, 200)
    assert diebold_mariano(e, e)["stat"] == 0.0


def test_scenario_is_weighted_mean():
    assert np.allclose(scenario_prices([0], [10], [20]), [0.3 * 0 + 0.4 * 10 + 0.3 * 20])


def test_features_have_no_lookahead():
    days = pd.date_range("2025-01-01", periods=30)
    mat = pd.DataFrame(np.random.default_rng(2).uniform(2000, 8000, (30, 96)), index=days)
    cap = pd.Series(10000.0, index=days)
    a = make_features(mat, cap)
    mat2 = mat.copy(); mat2.loc[days[-1]] = 99999.0   # change the delivery day's own prices
    b = make_features(mat2, cap)
    cols = [c for c in a.columns if c not in ("y",)]
    last_a = a[a["date"] == days[-1]][cols].reset_index(drop=True)
    last_b = b[b["date"] == days[-1]][cols].reset_index(drop=True)
    pd.testing.assert_frame_equal(last_a, last_b)


def test_proof_json_shape():
    p = PROCESSED / "proof.json"
    if not p.exists():
        return
    d = json.loads(p.read_text(encoding="utf-8"))
    for k in ("meta", "strategies", "series", "forecast_metrics", "rank_metrics", "dm_tests", "regimes", "notes"):
        assert k in d
    for s in d["strategies"].values():
        lo, hi = s["capture_ci"]
        assert lo <= s["capture"] <= hi
