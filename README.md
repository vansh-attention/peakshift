# PeakShift

**Battery dispatch for India's power exchange.** PeakShift forecasts tomorrow's 96 fifteen-minute IEX day-ahead prices (with an 80% band), plans when a grid battery should charge and discharge (a linear program over low / median / high price scenarios), and proves the rupees by replaying 977 days it never saw, each planned the day before and scored at the prices that actually cleared.

- **Headline (1 MW / 2 MWh, 88% round trip, 1 cycle a day, ₹500/MWh wear, 977 out-of-sample days):** PeakShift keeps **97.7%** of the perfect-hindsight profit (95% interval 97.3–98.0%), against **95.3%** for the same solver planned on yesterday's prices and **65.8%** for a fixed charge-at-noon, sell-in-the-evening rule. That is **+₹3,428 a day** over the fixed rule (95% CI ₹3,087–3,774), ahead on 98.8% of days.
- **Business case** (capex ₹0.75 Cr/MWh, 12 years, 11% cost of capital): merchant trading on PeakShift's plan returns an IRR of **19.4%** (NPV +₹59.6 lakh); the same battery on the fixed rule returns **8.7%** (NPV −₹14.9 lakh).
- Built for the IIM Mumbai Buildathon final, 6 December 2026.

## Run it (Windows)

Double-click **`start.bat`**. It starts the API on http://127.0.0.1:8000/ (or :8001 if 8000 is busy), waits for it, and opens Chrome in an app window. Close the "PeakShift API" window to stop.

Manual equivalent, from the repo root in PowerShell:

```powershell
$env:PYTHONPATH = "src;."
.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000
# open http://127.0.0.1:8000/
```

The API serves the built site from `web\dist`. Everything runs offline: the fonts are bundled and the data is local.

### First-time setup

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
cd web; npm install; npm run build; cd ..
```

### Develop

```powershell
# terminal 1: API with reload
$env:PYTHONPATH = "src;."; .venv\Scripts\python.exe -m uvicorn api.main:app --port 8000 --reload --reload-dir api --reload-dir src
# terminal 2: Vite dev server (proxies /api to :8000), prints its URL
cd web; npm run dev
```

Checks: `cd web; npm run build` (TypeScript + Vite), `npm run lint` (oxlint), and `.venv\Scripts\python.exe -m pytest -q` from the repo root (`pytest.ini` sets the paths).

## What's on the site

| Address | What |
|---|---|
| `/` | The scroll story: one real day (Wed 2 Dec 2026) as 96 cells → how it works → **Beat the algorithm** game (Sun 29 Nov 2026) → the 977-day proof → the business case |
| `/#play` | The game on its own |
| `/#plan` | Console: the plan for any day, re-solved live for any battery (`/#plan?d=2026-06-11` opens a given day) |
| `/#proof`, `/#thinks`, `/#invest`, `/#market` | Console: backtest, models, investment case, market |
| `/?beat=proof` | Opens the story on a beat (rehearsal); `?nolenis` turns off smooth scrolling |

**Presenter keys on the story** (clicker friendly): PgDn / → next beat, PgUp / ← previous, Home / End first / last. While the game is not on screen: ↓ / ↑ step beats, 1–9 jump to a beat, G game, P proof, C console. F5 is swallowed (clickers send it).

**Game keys** (while the game is on screen): B buy, S sell, E erase, D copy yesterday's best hours, C clear, R run (or replay), 1 / 2 / 3 / 0 day chips, Esc skip the replay.

## Configuration

| Variable | Default | Effect |
|---|---|---|
| `PEAKSHIFT_DEMO_DAY` | 2026-11-29 | Game day and the console's opening day |
| `PEAKSHIFT_STORY_DAY` | 2026-12-02 | The day the scroll story tells |
| `PEAKSHIFT_DIST` | `web\dist` | Serve a different build, e.g. `web\dist-known-good` |

Every day-level number on the site is computed live from these dates; nothing is typed in.

## Troubleshooting

- **"Data offline" stamp, empty number matrices:** the API is not running or not reachable. Start `start.bat` (or the uvicorn command) and reload.
- **Blank page at :8000:** `web\dist` is missing. Run `cd web; npm run build`, or serve the last good build: `$env:PEAKSHIFT_DIST = "web\dist-known-good"` before starting uvicorn.
- **Port 8000 busy:** `start.bat` falls back to 8001 by itself; with the manual command, pass `--port 8001`.
- **Scroll feels wrong on a projector or remote desktop:** add `?nolenis` to the address.
- **Python not found:** `start.bat` expects `.venv\Scripts\python.exe`; see First-time setup.

## How it works

1. **Data:** IEX day-ahead clearing prices, 15-minute blocks, 1 April 2022 to 3 December 2026 (1,708 days × 96 blocks).
2. **Forecast:** LightGBM quantile models (P10 / P50 / P90), retrained every month on all earlier days; a rolling conformal correction widens the band until it really covers 80% (80.1% measured; 66.5% raw). Median error ₹544/MWh against ₹656 for copying yesterday.
3. **Plan:** a linear program (HiGHS) maximises expected rupees across the low / median / high scenarios within the battery's power, energy, efficiency and cycle limits. It solves in milliseconds.
4. **Prove:** every day from April 2024 is planned with data up to the day before and valued at the prices that cleared, against perfect hindsight, yesterday's prices and the fixed rule. Intervals are moving-block bootstrap (7-day blocks, 2,000 resamples).
5. **Game:** the visitor paints a day; both their plan and PeakShift's are scored by the same server-side function, and actual prices are not sent to the browser until Run.

## Real vs assumed

- **Real:** every price (IEX day-ahead market clearing prices).
- **Assumptions, labelled and adjustable in the console:** battery 1 MW / 2 MWh, 88% round trip, 1 cycle a day, ₹500/MWh wear; capex ₹0.75 Cr/MWh; tender tariff ₹2.3 lakh/MW/month (2026 auctions cleared ₹1.8–2.4); merchant revenue falls 3% a year; O&M 2% of capex a year. PeakShift is a price-taker: a 1 MW battery does not move the clearing price.

Stack: Python (pandas, LightGBM, PuLP + HiGHS, FastAPI) and React + TypeScript (Vite, Lenis for the story's smooth scroll).
