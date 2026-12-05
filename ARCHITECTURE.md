# Architecture: PeakShift

PeakShift plans when a grid battery should charge and discharge on India's IEX day-ahead market (96 fifteen-minute blocks a day), one day ahead, and scores every plan at the prices that actually cleared. This file maps the whole system and then the front end's theming layer, which the re-theme in `PLAN.md` replaces. Visual decisions live in `DESIGN.md`; product truth in `PRODUCT.md`; per-area specs in `specs/` (`api.md`, `ml.md`, `ui.md`).

## 1. System at a glance

```
IEX market-snapshot API ──► data/raw/*.json ──► data/processed/dam_15min.parquet
        (src/peakshift/data/iex.py)      (data/build.py: tidy, cap regime per day)
                                                     │
                     ┌───────────────────────────────┼───────────────────────────────┐
                     ▼                               ▼                               ▼
     forecast.py (LightGBM quantile     optimize/dispatch.py (LP, HiGHS     finance.py (cash flows,
     P10/P50/P90, monthly refits,       via PuLP: charge/discharge/SoC      NPV, IRR, tornado,
     CQR band) → forecast_dam.parquet   per block; schedule_value)          break-even capex)
                     │                               │                               │
                     └──────────► evaluate.py / backtest.py ◄────────────────────────┘
                                  (strategies, capture, block bootstrap CIs,
                                   Diebold–Mariano, rank metrics, regimes)
                                          │
                     scripts/export_proof.py ──► data/processed/proof.json
                                          │
                     simulate.py (game physics: trim painted cells, score)
                                          │
                     api/main.py  FastAPI on 127.0.0.1:8000 ──► serves /api/* and web/dist
                                          │
                     web/ (Vite + React 19 + TS) built to web/dist ──► browser (projector)
```

One process, one port, fully offline: fonts are bundled, nothing is fetched from a CDN at run time. `start.bat` launches uvicorn (8000, or 8001 if busy) and opens Chrome in app mode. The Streamlit app (`app/streamlit_app.py`) is a fallback demo.

## 2. Python package (`src/peakshift`)

| Module | Responsibility | Key entry points |
|---|---|---|
| `data/iex.py` | Fetch the IEX market snapshot, one JSON per month under `data/raw/`; past months are never re-fetched. | `fetch_history(end, market)` |
| `data/build.py` | Tidy to one row per (date, block), add the price-cap regime per day, write `dam_15min.parquet`. | `PROCESSED` path constant |
| `forecast.py` | 16 lag/calendar/regime features; LightGBM quantile models refit monthly on an expanding window; quantiles sorted and clipped to the lagged cap; split-conformal (CQR) band on a rolling 60-day window. | `make_features`, `rolling_forecasts`, `conformalise` |
| `optimize/dispatch.py` | The dispatch LP: maximise Σ price × (discharge − charge) − wear, SoC dynamics with √RTE each way, SoC bounds, daily throughput cap, end SoC = start SoC. ~5–8 ms per day. | `Battery`, `optimise_day`, `schedule_value`, `naive_schedule` |
| `backtest.py` / `evaluate.py` | Day matrix, strategy backtest (perfect hindsight, scenario plan, P50 plan, yesterday → LP, fixed-hours rule), capture ratio with moving-block bootstrap, DM test, rank and forecast metrics, regimes. | `backtest_strategies`, `capture_ci`, `diebold_mariano`, `rank_metrics` |
| `finance.py` | Project cash flows, NPV/IRR, tornado, break-even capex; merchant vs tender revenue. | `Project`, `evaluate`, `tornado` |
| `simulate.py` | Game physics: run painted intents at full power, trim at full/empty/cycle limit, net cash path, presets. | `simulate_intent`, `preset_copy_yesterday`, `preset_noon_rule` |

`scripts/export_proof.py` runs the full backtest and ablation once and freezes every Proof-screen number into `data/processed/proof.json`.

## 3. HTTP API (`api/main.py`)

| Route | Returns | Used by |
|---|---|---|
| `GET /api/meta` | Data and forecast window, `demo_day`, `story_day`, battery and project defaults | App shell, landing, console |
| `GET /api/day/{date}` | Actual + forecast prices, five plans (scenario, P50, yesterday, rule, hindsight) with schedules, SoC, ₹ values; battery params as query args | Plan screen, landing story |
| `GET /api/game/{date}` | Yesterday's prices, sealed PeakShift plan, long-run stats (no actual prices until Run) | Game |
| `POST /api/simulate` | Scores a painted intent with the same server function as the reference plans | Game Run |
| `GET /api/market` | Latest day curve, month × hour heatmap, capped-block share | Market screen |
| `GET /api/proof` | `proof.json` | Proof, How it thinks, landing proof beats |
| `POST /api/finance` | NPV/IRR/tornado for a project config | Investment case, landing business beat |

Loaded frames and reference plans are `lru_cache`d in process; per-day scenario nets for the game's long run are cached on disk in `%TEMP%\peakshift-cache`. The built SPA is served from `web/dist` (override with `PEAKSHIFT_DIST`, e.g. `web\dist-known-good`).

## 4. Front end (`web/src`)

### 4.1 Routing and shell (`App.tsx`)
Hash routes, no router library. Empty/unknown hash → the **landing story**; `#play` → the game alone; `#market #plan #proof #thinks #invest` → the **console** (shell + screen). `meta` and `proof` are fetched once here and passed down. Scroll resets on route change.

### 4.2 Folders
| Folder | Contents |
|---|---|
| `screens/` | One file per route: `Landing`, `Market`, `Plan`, `Proof`, `Thinks`, `Invest`. |
| `landing/` | The scroll story: stage components (`DayStage`, `HowTrack`, `ProofStage`, `GameSlot`), beat manifest (`story.ts`), presenter keys (`usePresenter.ts`), data loader (`useStoryData.ts`), cell-unit layout helpers, `landing.css`. |
| `game/` | "Beat the algorithm": `Game.tsx` (state machine: paint → run → results), `GameGrid`, `SocMeter`, `Results`, `useRunClock`, API types (`gameApi.ts`), `game.css`, dev mock. |
| `components/` | Shared exhibits: `DayGrid`, `PlanChart`, `PriceOnly`, `CumChart`, `Heatmap`, `Bars`, `StratBars`, `Exhibit`, `GridNumber`, `BigNumber`, `useWidth`. |
| `lib/` | `api.ts` (typed fetch client), `scroll.ts` (scroll director), `sim.ts` (client-side battery physics for the paint preview), `assumptions.ts` (finance defaults shared by landing and Invest), `format.ts`, `hooks.ts` (`useAsync`). |

### 4.3 Landing story mechanics (unchanged by the re-theme)
- **Lenis** smooths the wheel; each stage is a tall section with a `position: sticky` pin.
- **`lib/scroll.ts`** is the director: on every scroll frame it writes `data-step`, `data-seen`, `--sp` (progress through the current step) and `--p` (through the stage) onto the DOM. React never re-renders per frame. Claims and cell states change through CSS on `[data-step]`; only data-carrying things (curve draw, playhead, battery fill, running ₹, cumulative lines) are scrubbed by `--sp`/`--p`.
- **Beats** (`story.ts`, 16 of them) are the presenter's units; `usePresenter.ts` maps PgDn/PgUp/arrows/Home/End/digits/G/P/C to beats so a clicker always lands on a clean end state.
- **Board:** a 35 × 20 grid of `--c` cells (22–60px), everything placed in cell units, so the layout scales from 1000 × 720 to 1920 × 1080.
- Reduced motion: every step shows its end state.

### 4.4 Charts
Hand-built SVG with `d3-scale`/`d3-shape` only; widths from `useWidth`. Line draw-ins use clip-path wipes (dash offsets break with `vector-effect: non-scaling-stroke`).

### 4.5 Styling and theming layer
Today (Crouwel grid world):
- `index.css` (276 lines): font imports (Archivo, Archivo Narrow, Chakra Petch), `:root` tokens (`--ink`, `--blue`, `--charge`, `--discharge`, `--cap`, `--display`, `--sans`, `--narrow`, spacing `--s1…--s7`, `--ease`), the page-wide graph-paper background, the black rail shell, page head, exhibits, controls.
- `landing/landing.css` (292 lines): board variables (`--c`, grey ramps `--r0…--r4`, `--l0…--l4`, `--buy` hatch, `--band-fill`), stage, claim and cell styles.
- `game/game.css` (352 lines): game board, tools, run and results.
- About 470 `var(--…)` uses, so most colour and type flow through tokens; roughly 40 hex literals remain in TSX/CSS (mainly SVG fills and strokes in charts and `GridNumber` tones) and must move to tokens.

After the re-theme (target, see `PLAN.md`):
```
tokens.css      DESIGN.md frontmatter as CSS custom properties (colour, type, spacing, motion); the only place hex lives
   ▼
base.css        reset, fonts (Geist + Geist Mono, bundled), body, focus, selection, scrollbars
   ▼
primitives.css  .btn (ghost/solid/on-dark), .meta, .tag, .tabs, .module, .bracket, .stat-band, .slider
   ▼
surface CSS     shell.css (top bar, console page), landing.css, game.css: layout only, consuming primitives + tokens
```
React components gain a few presentational primitives (`TopBar`, `Bracket`, `StatBand`, `Figure`, `Tag`) and charts read series colours from one `lib/theme.ts` map that mirrors the tokens, so SVG never hard-codes hex. `GridNumber` is replaced by `Figure` (light tabular numerals with a mono unit label), keeping the same props so call sites change by import only.

## 5. Build, run, test
- Dev: `uvicorn api.main:app --reload` on :8000 and `npm run dev` in `web/` (Vite proxies `/api`).
- Build: `cd web && npm run build` (tsc + Vite) → `web/dist`, served by the API. `web/dist-known-good` is the last verified build, the demo fallback.
- Checks: `npm run lint` (oxlint), `.venv\Scripts\python.exe -m pytest -q` (440 tests: dispatch, evaluate, finance, simulate, API incl. hostile tests).

## 6. Invariants the re-theme must not break
- No hard-coded result numbers in the UI; allowed literals are 96, 15, 24 and labelled assumptions.
- Offline, one port; fonts bundled.
- Colour is never the only carrier of meaning (buy hatched, trimmed crossed, selection marked).
- Projector legibility: text ≥14px, numbers ≥20px, dim by colour not opacity.
- Presenter keys and beat order; reduced-motion end states; the game's key capture (`[data-own-keys]`).
- Known content issue, not a theming one: `story.ts` `CAP_RS = 10000` and the "since 2022" capped-share line assume a ₹10,000 ceiling for the whole window; the 2022-23 ceiling was ₹12,000 (see the paper notes).
