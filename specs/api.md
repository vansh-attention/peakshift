# Spec: API (boundary between backend and frontend tickets)

FastAPI app `api/main.py`. It imports `src/peakshift/*` and holds no model logic. All money is in ₹, prices in ₹/MWh, power in MW, energy in MWh, and Δt = 0.25 h. NaN is serialised as `null`.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/meta` | `forecast_start/end`, `data_start/end`, `n_days`, `demo_day` (game day, default `2026-11-29`, env `PEAKSHIFT_DEMO_DAY`), `story_day` (landing story, default `2026-12-02`, env `PEAKSHIFT_STORY_DAY`), default `battery`, default `project`, `assumptions[]` |
| GET | `/api/day/{YYYY-MM-DD}?power&energy&rte&cycles&wear` | `time[96]`, `actual[96]`, `has_forecast`, `p10/p50/p90/lo80/hi80/naive1[96]` (when forecast exists), `plans.{perfect,naive_rule,forecast,yesterday}` each `{charge[96], discharge[96], soc[96], cash[96], cum[96], gross_rs, wear_rs, net_rs, mwh_discharged, capture}` (plus `scenario` when forecast exists) |
| GET | `/api/game/{YYYY-MM-DD}?power&energy&rte&cycles&wear` | the painting screen's inputs, **never the day's actual prices** (see below) |
| POST | `/api/simulate` | scores a painted day against PeakShift, hindsight and the fixed rule (see below) |
| GET | `/api/market` | month × hour mean MCP heatmap, `share_at_cap` |
| GET | `/api/proof` | `data/processed/proof.json` (503 until built by `scripts/export_proof.py`) |
| POST | `/api/finance` | body = `finance.Project` fields; returns `mixes.{merchant,tender,hybrid}` (npv, irr, payback, breakeven_capex, cashflows) + `tornado[]` |
| GET | `/*` | the built React app from `web/dist` (env `PEAKSHIFT_DIST`, absolute or relative to the repo root, serves another build such as `web/dist-known-good`) |

**Invariants (tested in `tests/test_api.py`):**
- SoC stays within its bounds.
- Every plan's ₹ is at most the perfect plan's ₹.
- `/api/day` equals a direct `optimise_day` / `schedule_value` call.
- Finance IRR equals `finance.evaluate`.

Every plan is valued at **actual** prices; plans are made on forecast prices.

Both featured days must be dates with a full forecast; an invalid env value falls back to the default.

## `GET /api/game/{date}`

Same battery query parameters and limits as `/api/day`. There is deliberately **no `actual` key anywhere** in the response: the person paints with what PeakShift knew (prices up to D−1).

```
{ date, weekday, yesterday_date, time[96],
  yesterday[96],                       // actual prices of D−1 (= /api/day's naive1)
  cap,                                 // price cap for the date (10000 if unknown)
  forecast: {p10[96], p50[96], p90[96]},
  battery: {power_mw, energy_mwh, rte, soc_min, soc_max, soc_start, cycles_per_day, deg_cost_rs_per_mwh},
  full_power_blocks: {buy, sell},      // full-power blocks to fill / empty: {8, 7} by default
  presets: {copy_yesterday[96], noon_rule[96]},   // -1 sell, 0 idle, 1 buy
  range: {start, end},                 // dates that have forecasts
  longrun: null | {                    // default battery only
    n_days, period[2], peakshift, peakshift_ci[2], yesterday_lp, fixed_rule,   // from proof.json
    copy_yesterday, noon_rule,         // Σ net / Σ perfect over every forecast day (simulator)
    copier_wins_share, copier_win_avg_rs, peakshift_win_avg_rs,               // copier vs scenario, daily; scenario re-solved live per day (cached on disk in %TEMP%\peakshift-cache), any positive margin counts
    p10_capture: {peakshift, copy_yesterday} } }                              // 10th pct of daily capture
```

- `copy_yesterday`: buy yesterday's cheapest contiguous window of `buy` blocks, then sell its dearest window of `sell` blocks after that.
- `noon_rule`: buy 12:00–14:00, sell 18:00–20:00.
- 404 `{"detail"}` for a date with no prices; 404 naming the valid range for a date with prices but no forecast.

## `POST /api/simulate`

Body `{"date": "YYYY-MM-DD", "intent": [96 × -1|0|1], "power", "energy", "rte", "cycles", "wear"}`. The battery fields are optional, with `/api/day`'s defaults and limits.

422 for: an intent that is not exactly 96 entries, a value outside {-1, 0, 1}, any non-integer entry (`0.5`, `1.0`, `true`, `"1"`), a missing intent, a bad date, or an extra key. 404 as for `/api/game`.

```
{ date, weekday, battery, time[96], actual[96], yesterday[96],
  plans: {
    you:        {intent, charge, discharge, soc, clipped ("" | "full" | "empty" | "cycle"), cash, cum,
                 gross_rs, wear_rs, net_rs, mwh_discharged, capture, leftover_mwh, n_clipped},
    scenario:   {charge, discharge, soc, cash, cum, gross_rs, wear_rs, net_rs, mwh_discharged, capture},
    perfect:    {…same keys as scenario},
    naive_rule: {…same keys as scenario} },
  result: {vs_scenario_rs, outcome: "win" | "tie" | "loss", tie_band_rs} }
```

- `charge` and `discharge` are MW per block; `soc` is MWh at the **end** of each block (`you` uses the simulator's own SoC, which can end above the start).
- `cash[t] = actual[t]·(discharge[t] − charge[t])·0.25 − wear·discharge[t]·0.25` (₹ at actual prices, net of wear), and `cum` is its running sum, so `cum[95] = net_rs`.
- `capture = net_rs / perfect.net_rs` (`null` if perfect ≤ 0).
- `vs_scenario_rs = you.net_rs − scenario.net_rs`. `tie_band_rs = 0.005 × perfect.net_rs`, and the outcome is `tie` when `|vs_scenario_rs| ≤ tie_band_rs`.
- `scenario` is the same schedule `/api/day` returns as `plans.scenario`, so the two `net_rs` values are equal.
- Simulator (`src/peakshift/simulate.py`): every painted block runs at full power and the physics trims it.
  - η = √rte. A buy is cut at the top of the band (`full`). A sell is cut at the bottom (`empty`) or when the daily cycle budget of `cycles × usable` MWh drawn from storage is spent (`cycle`).
  - Energy left at midnight earns nothing (`leftover_mwh`).

## Unknown paths

Any `/api/...` path with no route returns **404 JSON** `{"detail": "Not found"}`, never the HTML app. Static paths that resolve outside the dist folder are refused with the same 404. `index.html` is sent with `Cache-Control: no-cache`.

**More invariants (tested in `tests/test_api.py` and `tests/test_simulate.py`):**
- `/api/game` contains no `actual` key.
- `/api/simulate`'s `you.net_rs` equals a direct `simulate_intent` + `schedule_value` call, and its scenario equals `/api/day`'s.
- `cum[95] = net_rs` for every plan.
- 300 random painted days never beat hindsight.
