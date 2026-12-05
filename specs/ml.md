# Spec: ML pipeline (forecast → optimise → prove)

Every number below comes from `data/processed/proof.json` (built by `scripts/export_proof.py`, about 50 s). Test window: 1 Apr 2024 → 3 Dec 2026, 977 out-of-sample days. Battery: 1 MW / 2 MWh, 88% RTE, 1 cycle/day, ₹500/MWh wear.

## 1. Forecast (`src/peakshift/forecast.py`)
- **Timing and leakage:** IEX clears day D on D-1, so features for D use prices up to D-1 only. `tests/test_evaluate.py::test_features_have_no_lookahead` changes day D's prices and asserts that D's features don't move.
- **Baselines:** same block yesterday (naive1), same block last week (naive7).
- **LightGBM quantile regression:** one model each for P10/P50/P90 (pinball loss), 16 features (block, calendar, D-1/D-2/D-7 lags, yesterday's mean/max/min, 7-day block mean/std/max, price-cap regime). Retrained monthly on an expanding window.
- **Conformalised quantile regression:** a rolling 60-day calibration window, correction = empirical quantile of band-miss scores. Coverage goes from 66.5% raw to 80.1% (target 80%).
- **Accuracy:** MAE ₹544 vs ₹656 (yesterday) vs ₹1,055 (last week). Diebold–Mariano vs yesterday: stat −9.6, p < 0.001.

## 2. Optimise (`src/peakshift/optimize/dispatch.py`)
LP per day in PuLP, solved by HiGHS in about 8 ms:
- **Objective:** max Σ p_t (d_t − c_t) Δt − wear · Σ d_t Δt.
- **SoC:** s_t = s_{t−1} + η c_t Δt − d_t Δt / η, with η = √RTE.
- **Bounds:** power and SoC limits.
- **Daily limits:** the day ends at its starting SoC, and Σ d_t Δt / η ≤ cycles × usable MWh.

**Scenario plan** (`evaluate.scenario_prices`): one schedule that maximises expected profit over the P10/P50/P90 scenarios, weighted 0.3/0.4/0.3 (fixed in advance). Because the LP is linear in price, this is the LP on the weighted-mean price. It beats the median-only plan because price risk is skewed towards the cap.

## 3. Prove (`src/peakshift/evaluate.py`)
- **Valuation:** every plan is valued at **actual** prices. Capture = Σ strategy ₹ / Σ perfect-hindsight ₹.
- **Confidence intervals:** moving-block bootstrap, 7-day blocks, 2,000 resamples.

| Strategy | Captured | 95% interval | ₹/MW-yr |
|---|---|---|---|
| Perfect hindsight | 100% | — | 40.6 lakh |
| **PeakShift scenario plan** | **97.7%** | 97.3–98.0 | 39.6 lakh |
| Median forecast (P50 → LP) | 96.6% | 96.1–97.1 | 39.2 lakh |
| Yesterday's prices → LP | 95.3% | 94.7–95.9 | 38.7 lakh |
| Fixed-hours rule | 65.8% | 62.3–69.1 | 26.7 lakh |

- **Paired test:** PeakShift beats the fixed rule by about ₹3,400/day, and beats it on 99% of days.
- **Rank metrics:** Spearman is 0.956 (LightGBM) vs 0.954 (yesterday). Ranking is barely better; the gain comes from fewer big misses and from the calibrated quantiles.
- **Ablation** (single fit, train < 1 Oct 2025): dropping the lags raises MAE from ₹558 to ₹843; dropping the calendar raises it to ₹616.
- **Feature importance:** "same block yesterday" carries 52% of the gain.
- **Regimes:** 810 of 977 days touch the price cap.

## Honest caveats
- "Yesterday's prices" + LP already captures 95.3%: the optimiser's timing is most of the value.
- Price-taker assumption: a 1 MW battery doesn't move the price.
- The CRPS figure is a 3-quantile approximation.
