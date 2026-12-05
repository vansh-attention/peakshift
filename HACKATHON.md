# HACKATHON.md: PeakShift (battery dispatch optimiser for India's power exchange)

> Every agent or session reads this first. Update it at the end of each slice. Full plan: `C:\Users\Vansh Khosla\.claude\plans\synthetic-marinating-hellman.md`. Idea bank: Obsidian `raw/PROJECTS (Serious)/Hackathons/IITB one.md`.

## Event
- **Event:** BUILDATHON, "Build. Analyse. Innovate." (IIM Mumbai). Open problem choice, teams of 4.
- **Final:** 6 Dec 2026, slot time unknown (assume morning). **Feature freeze: 5 Dec 2026, 20:00 IST.**
- **Format:** 6 min (slides + live demo of the working prototype) + 3 min judges' Q&A.
- **Judging:** problem understanding · solution · working demo · technical feasibility + business understanding. Must "use data to support decisions".
- **Team:** Data/ML + business/finance (no web dev), so all Python.
- **Commit permission:** NO standing permission. **Ask before every commit or push.**

## Pitch
**For battery developers and large power buyers in India, who can't tell when a battery pays, PeakShift forecasts tomorrow's exchange prices, plans the charge/discharge schedule, and proves the ₹ value on real IEX data.**

**Demo moment:** pick a day → forecast band + the optimiser's charge/discharge bars → "₹X today vs ₹Y for the naive rule; over 2023–26 it captured N% of the perfect-hindsight profit; IRR Y% merchant vs tender."

## Demo path
1. Tomorrow's plan (forecast band, schedule, SoC, ₹ vs naive)
2. Proof: backtest Apr 2023 → Nov 2026 (perfect / forecast+opt / naive), % captured, forecast metrics
3. Investment case: merchant vs tender (₹1.8–2.4 lakh/MW/month) vs hybrid; IRR/NPV/payback; sensitivities

## Stack
Python 3.13 `.venv` · pandas · LightGBM (quantile) · split conformal · PuLP + HiGHS LP · Plotly · Streamlit (custom theme). Data: IEX DAM API (`/api/v1/dam/market-snapshot?interval=ONE_FOURTH_HOUR`), cached in `data/raw`, tidy parquet in `data/processed`.

## Live
- **Website (main demo):** `cd web && npm run build`, then `PYTHONPATH="src;." .venv/Scripts/python.exe -m uvicorn api.main:app --port 8000` → http://localhost:8000. Dev: `npm run dev` in web/ (proxies /api to :8000).
- **Fallback (Streamlit):** `PYTHONPATH=src .venv/Scripts/python.exe -m streamlit run app/streamlit_app.py` → http://localhost:8501
- **Deployed:** not yet (Streamlit Cloud needs a GitHub push, so ask the user first)
- **Demo login:** none needed (no auth)
- **Refresh data:** `PYTHONPATH=src python -m peakshift.data.iex dam` then `PYTHONPATH=src .venv/Scripts/python.exe -m peakshift.data.build`
- **Tests:** `PYTHONPATH=src .venv/Scripts/python.exe -m pytest tests -q`

## Slices
| # | Slice | Est | Status | Notes |
|---|---|---|---|---|
| 0 | Scaffold, venv, data fetch + tidy parquet, app hello + spread heatmap | 2h | done | 1,708 days × 96 blocks, 0 gaps |
| 1 | LP optimiser + perfect/naive backtest | 2h | done | PuLP 4 API (m.add_variable, LpSolveStats); HiGHS; 8 ms/day |
| 2 | Forecast: baselines, LightGBM quantile, conformal | 3h | done | `python -m peakshift.forecast` → forecast_dam.parquet |
| 3 | Forecast + optimiser backtest, % captured | 2h | done | cached in app per battery setting |
| 4 | Finance: merchant vs tender vs hybrid | 2h | done | IRR/NPV/payback, break-even capex, tornado |
| 5 | (superseded by plan v2: website tickets below) | | | |

### Plan v2 tickets: website + deeper ML (specs in `specs/`, design in PRODUCT.md / DESIGN.md)
| # | Ticket | Status | Notes |
|---|---|---|---|
| T0 | Specs + impeccable init (PRODUCT.md) + direction round | done | User chose **Crouwel Grid** (bolder re-roll). Contract in .impeccable/surfaces/web-src-app-tsx.md; specs/ml.md, api.md, ui.md |
| B1 | FastAPI `api/main.py`: meta, day (live LP), market, finance, proof, serves web/dist | done | 6 tests in tests/test_api.py; telemetry disabled (old opentelemetry-api clash) |
| B2 | ML iteration → `scripts/export_proof.py` → proof.json | done | Done inline (the named tmux teammate never started). Scenario plan 97.7% [97.3–98.0] is the new headline; tests/test_evaluate.py |
| F1 | Vite+React+TS scaffold `web/`, tokens, shell, API client | done | Crouwel tokens, Chakra Petch + Archivo bundled offline |
| F2 | Tomorrow's plan screen, live sliders | done | 96-cell DayGrid + grid-built rebuilding ₹ numeral |
| F3 | Proof + How-it-thinks screens | done | from proof.json, nothing hard-coded |
| F4 | Investment screen | done | merchant revenue defaults to the backtest ₹/MW-yr |
| T9 | Fresh-agent tests, finish review, DESIGN.md (documenter), freeze, kit | todo | |

## Cut list
Ancillary-services markets, multi-market co-optimisation, degradation physics beyond a ₹/MWh wear cost, auth/DB, mobile. Stretch: Chronos/Timestral zero-shot comparison, RTM channel.

## Real vs mocked
- Real: IEX DAM 15-minute clearing prices, Apr 2022 → yesterday.
- Assumptions (labelled, adjustable): battery specs (1 MW / 2 MWh, 88% RTE, 1 cycle/day), wear cost, capex (~₹1.5–1.8 Cr/MWh, unverified blog), VGF, tender tariff, discount rate. Price-taker assumption.

## Headline numbers (1 MW / 2 MWh, 88% RTE, 1 cycle/day, ₹500/MWh wear; Apr 2024 → 3 Dec 2026, 977 days, out-of-sample)
- **Scenario plan (P10/P50/P90 → LP) captures 97.7% [97.3–98.0]** (new headline). Median-only forecast + optimiser captures **96.6%** of perfect-hindsight profit; naive rule **65.8%**; **+47%** vs naive. ₹39.2 lakh per MW-year (perfect ₹40.6, naive ₹26.7).
- Honest caveat: planning on "same block yesterday" already captures 95.3%. The optimiser's timing is most of the value; LightGBM adds ~1.3 pts.
- Forecast MAE: LightGBM ₹544/MWh vs ₹656 (yesterday) vs ₹1,055 (last week): 17% better than the best naive. 80% band coverage: 66.5% raw → **80.1% conformal**.
- Finance at capex ₹0.75 Cr/MWh, 11%: merchant IRR 18.8%, tender 12.3%, hybrid (50%) 15.6%. Break-even capex: merchant ₹0.99 Cr/MWh, tender ₹0.79 Cr/MWh.
- Market: 14.8% of all blocks since Apr 2022 cleared at the price cap.

## Log (newest first)
- 2026-12-05 ~10:00: Crouwel Grid design built across 5 screens; proof.json (scenario plan 97.7%, DM p<0.001, bootstrap CIs, ablation, regimes). 22 tests pass. Next: fresh-agent tests, finish review, DESIGN.md, then freeze + kit.
- 2026-12-05 02:30: Plan v2 approved (website + deeper ML). PRODUCT.md, specs/api.md, specs/ui.md; FastAPI B1 done; Vite scaffold; design decision page open.
- 2026-12-04 night: Slices 0–4 done, 10 tests pass, app renders with no exceptions (AppTest). Server running at localhost:8501 (detached).
- 2026-12-04: Plan approved. Verified the IEX API (96 blocks/day, history from 1 Apr 2022, cap ₹20k/MWh in 2022 and ₹10k later; 1 Dec 2026 19:00 = ₹10,000). Wrote the fetcher, the parquet builder, the LP optimiser and its tests. GateGuard hook: state facts before each new file.

## Next step
Slice 5, design pass: run impeccable, offer the user 2–3 directions, write DESIGN.md, apply a custom Streamlit theme (.streamlit/config.toml + CSS) and a Plotly template. Then the freeze and the submission kit. Ask before any commit.
