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

## Demo path (plan v3: the landing replaces most slides; ~6:00)
1. 0:00–0:15 Landing hero (`/`), PgDn.
2. 0:15–1:30 Story on Wed 2 Dec: 96 prices → solar trough → cap → battery moves energy (₹ scrubs to ₹12,572) → "choose a day early" → "that choice is battery optimisation". PgDn per beat.
3. 1:30–2:30 Game on Sun 29 Nov: **D** paints "copy yesterday", **R** runs the race; PeakShift wins; the 977-day line follows.
4. 2:30–3:15 Proof wall (97.7% vs 95.3% vs 65.8%, cumulative lines) → business: merchant IRR 19.4% (NPV +₹59.6 lakh) on PeakShift vs 8.7% (−₹14.9 lakh) on the fixed rule.
5. 3:15–5:15 **C** opens the console: Plan on 29 Nov (hover a cell; drag Energy 2→4 MWh, re-solved live), Proof, Investment.
6. 5:15–6:00 Close.

## Stack
Python 3.13 `.venv` · pandas · LightGBM (quantile) · split conformal · PuLP + HiGHS LP · Plotly · Streamlit (custom theme). Data: IEX DAM API (`/api/v1/dam/market-snapshot?interval=ONE_FOURTH_HOUR`), cached in `data/raw`, tidy parquet in `data/processed`.

## Live
- **Website (main demo):** double-click `start.bat` (API on :8000, or :8001 if busy; opens a Chrome app window). Manual: `cd web && npm run build`, then `PYTHONPATH="src;." .venv/Scripts/python.exe -m uvicorn api.main:app --port 8000`. Dev: `npm run dev` in web/ (proxies /api to :8000). Full instructions: README.md.
- **Fallback build:** `web/dist-known-good` (serve with `PEAKSHIFT_DIST=web/dist-known-good`).
- **Fallback (Streamlit):** `PYTHONPATH=src .venv/Scripts/python.exe -m streamlit run app/streamlit_app.py` → http://localhost:8501
- **Deployed:** not yet (Streamlit Cloud needs a GitHub push, so ask the user first)
- **Demo login:** none needed (no auth)
- **Refresh data:** `PYTHONPATH=src python -m peakshift.data.iex dam` then `PYTHONPATH=src .venv/Scripts/python.exe -m peakshift.data.build`
- **Tests:** `.venv/Scripts/python.exe -m pytest -q` (pytest.ini sets paths): 440 passed, 1 xfailed (5 Dec, 13:45).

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

### Plan v3 tickets: scroll-story landing + "Beat the algorithm" + console fixes
| # | Ticket | Status | Notes |
|---|---|---|---|
| S1 | Backend: `simulate.py`, `GET /api/game/{date}` (no actual prices), `POST /api/simulate`, `meta.demo_day/story_day`, SPA 404 safety net, start.bat, requirements | done | Lane A; 440 tests pass incl. hostile tests |
| G1 | Game UI (`web/src/game/`), `lib/sim.ts` physics preview | done (phase 1) | Lane B |
| G2 | Game wired to live API, run race, results | done | Verified 14:13 on the live API: 29 Nov D then R gives PeakShift +₹1,010 (95.8% vs 86.4%); no mock in the prod bundle. Lane B QA pass running. Gate: the user plays it once |
| L1 | Landing scroll story: Lenis, director (`lib/scroll.ts`), GridNumber, DayStage A–B7, HowTrack, ProofStage, Business, CTA, presenter keys | done | Verified at 1024×768, 1280×720, 1366×768, 1440×900, 1920×1080 |
| L2 | Landing fixes | done | Line draw-ins use clip wipes (dash + non-scaling-stroke broke at 1920); comma glyph has a tail; letterbox band gridded; one ₹ lakh unit |
| C1 | Console: Plan opens on demo day + `#plan?d=`; legibility CSS (14px floor, colour dimming, gridline #d3dced, ≤1366 rule); DayGrid above chart; GridNumber numerals; strategy bars; earned-gap plane; hover readout; Proof claim titles + 1-unit chart; Invest shares landing finance defaults | done | REDESIGN.md items 1, 2, 4 (numerals), 5, 6 (titles), 7, 9 |
| V1 | Verification: pytest, build, lint, 4 sizes, click-through, offline, provenance (`PEAKSHIFT_DEMO_DAY=2026-06-11`), timing ≤ 5:45 | todo | 18:30–19:30 |
| K1 | Kit: README (done), HACKATHON.md, specs, PRODUCT.md, final build, dist-known-good, rehearsals, Q&A | in progress | |

## Cut list
Ancillary-services markets, multi-market co-optimisation, degradation physics beyond a ₹/MWh wear cost, auth/DB, mobile. Stretch: Chronos/Timestral zero-shot comparison, RTM channel.

## Real vs mocked
- Real: IEX DAM 15-minute clearing prices, Apr 2022 → yesterday.
- Assumptions (labelled, adjustable): battery specs (1 MW / 2 MWh, 88% RTE, 1 cycle/day), wear cost, capex (~₹1.5–1.8 Cr/MWh, unverified blog), VGF, tender tariff, discount rate. Price-taker assumption.

## Headline numbers (1 MW / 2 MWh, 88% RTE, 1 cycle/day, ₹500/MWh wear; Apr 2024 → 3 Dec 2026, 977 days, out-of-sample)
- **Scenario plan (P10/P50/P90 → LP) captures 97.7% [97.3–98.0]** (new headline). Median-only forecast + optimiser captures **96.6%** of perfect-hindsight profit; naive rule **65.8%**; **+47%** vs naive. ₹39.2 lakh per MW-year (perfect ₹40.6, naive ₹26.7).
- Honest caveat: planning on "same block yesterday" already captures 95.3%. The optimiser's timing is most of the value; LightGBM adds ~1.3 pts.
- Forecast MAE: LightGBM ₹544/MWh vs ₹656 (yesterday) vs ₹1,055 (last week): 17% better than the best naive. 80% band coverage: 66.5% raw → **80.1% conformal**.
- Finance at capex ₹0.75 Cr/MWh, 11%, merchant revenue ₹40 lakh/MW-yr (backtest ₹39.6, rounded as the slider holds it): merchant IRR **19.4%** (NPV +₹59.6 lakh), hybrid (50%) 15.8%, tender 12.3%; merchant on the fixed rule 8.7% (NPV −₹14.9 lakh). Break-even capex: merchant ₹1.01 Cr/MWh, tender ₹0.79 Cr/MWh. Landing and console use the same defaults (`web/src/lib/assumptions.ts`).
- Paired vs the fixed rule: +₹3,428/day [3,087–3,774], better on 98.8% of days. Vs yesterday's prices: +₹144/day [92–194], better on 48.5%.
- Market: 14.8% of all blocks since Apr 2022 cleared at the price cap.

## Log (newest first)
- 2026-12-05 ~15:00: Checkpoint commit c7c622b (54 files) pushed to branch `checkpoint/landing-game` on GitHub at the user's request; `main` still at c39edd2 until the user says to move it. Suite 440 passed / 1 xfailed before commit.
- 2026-12-05 ~14:50: Lanes A and B finished (7 agents). Lane A fixed all 25 hostile-test failures (440 passed, 1 xfailed); long-run stats now re-solve PeakShift per day and cache on disk in %TEMP%\peakshift-cache, so the very first server start takes ~7 s extra: start it once before the demo. Lane B QA fixed every game item (error state, projector type sizes, XGA fit down to 1000x720). Main agent: clicker keys no longer swallowed after a click inside the game (verified: PgDn from the game beat reaches the proof); landing game section fits 720px; copier line reworded to 'earns more on 34% of days, usually by a little' (by the game's 0.5% tie band it wins only ~15%); Plan grid shows dashed fixed-rule windows; stat tables no longer wrap numbers at 1366. dist rebuilt.
- 2026-12-05 ~14:13: Game runs end to end on the live API (race + results, all four outcome planes checked by Lane B). `#play` padding removed so it fits 720px. Landing copy now reads day count and discount rate from data. Long-run copier figures from `/api/game` are 93.6% / wins 34% of days by ₹166; PeakShift wins by ₹801 (quote these, not the plan's older 92.7% / 28% / ₹194). Demo stays on 29 Nov: copy-yesterday ties PeakShift on 13 of 28 November days.
- 2026-12-05 ~14:10: Plan v3 underway. Landing scroll story built and checked at five sizes; console fixes from REDESIGN.md landed (strategy bars, earned-gap plane, hover readout, claim titles, legibility); README.md written. Lane A done (440 tests); Lane B wiring the game to the live API. Next: 15:30 gate (user plays the game), then verification and freeze at 20:00. Ask before any commit.
- 2026-12-05 ~10:00: Crouwel Grid design built across 5 screens; proof.json (scenario plan 97.7%, DM p<0.001, bootstrap CIs, ablation, regimes). 22 tests pass. Next: fresh-agent tests, finish review, DESIGN.md, then freeze + kit.
- 2026-12-05 02:30: Plan v2 approved (website + deeper ML). PRODUCT.md, specs/api.md, specs/ui.md; FastAPI B1 done; Vite scaffold; design decision page open.
- 2026-12-04 night: Slices 0–4 done, 10 tests pass, app renders with no exceptions (AppTest). Server running at localhost:8501 (detached).
- 2026-12-04: Plan approved. Verified the IEX API (96 blocks/day, history from 1 Apr 2022, cap ₹20k/MWh in 2022 and ₹10k later; 1 Dec 2026 19:00 = ₹10,000). Wrote the fetcher, the parquet builder, the LP optimiser and its tests. GateGuard hook: state facts before each new file.

## Next step
15:30 gate: the user plays the game once (if it isn't working, hide it behind a flag). Then V1 verification, specs/ui.md + specs/api.md + PRODUCT.md updates, final build, refresh `web/dist-known-good`, cold `start.bat`. Freeze 20:00. Ask before any commit or push.
