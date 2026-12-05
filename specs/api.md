# Spec: API (boundary between backend and frontend tickets)

FastAPI app `api/main.py`. It imports `src/peakshift/*` and holds no model logic. All money is in ₹, prices in ₹/MWh, power in MW, energy in MWh, and Δt = 0.25 h. NaN is serialised as `null`.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/meta` | `forecast_start/end`, `data_start/end`, `n_days`, default `battery`, default `project`, `assumptions[]` |
| GET | `/api/day/{YYYY-MM-DD}?power&energy&rte&cycles&wear` | `time[96]`, `actual[96]`, `has_forecast`, `p10/p50/p90/lo80/hi80/naive1[96]` (when forecast exists), `plans.{perfect,naive_rule,forecast,yesterday}` each `{charge[96], discharge[96], soc[96], gross_rs, wear_rs, net_rs, mwh_discharged, capture}` |
| GET | `/api/market` | month × hour mean MCP heatmap, `share_at_cap` |
| GET | `/api/proof` | `data/processed/proof.json` (503 until built by `scripts/export_proof.py`) |
| POST | `/api/finance` | body = `finance.Project` fields; returns `mixes.{merchant,tender,hybrid}` (npv, irr, payback, breakeven_capex, cashflows) + `tornado[]` |
| GET | `/*` | the built React app from `web/dist` |

**Invariants (tested in `tests/test_api.py`):**
- SoC stays within its bounds.
- Every plan's ₹ is at most the perfect plan's ₹.
- `/api/day` equals a direct `optimise_day` / `schedule_value` call.
- Finance IRR equals `finance.evaluate`.

Every plan is valued at **actual** prices; plans are made on forecast prices.
