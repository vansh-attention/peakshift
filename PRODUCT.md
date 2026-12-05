# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Vite + React + TypeScript front end (in `web/`), served as static files by a FastAPI backend (`api/main.py`) that imports the Python package `src/peakshift`. Charts are hand-built SVG (d3-scale / d3-shape only). It must run fully offline on one port, with no CDN fonts or scripts. The Streamlit app (`app/streamlit_app.py`) stays as a fallback demo.

## Users
Primary: **battery developers and investors in India** deciding whether a grid battery pays and how to earn from it: trade the day-ahead price spread (merchant), sign a capacity tender, or mix the two. Secondary: operators who need tomorrow's charge/discharge schedule. Evaluating audience for this build: IIM Mumbai Buildathon judges (business-school faculty and industry), watching a 6-minute live demo on a projector, then 3 minutes of Q&A.

## Product Purpose
PeakShift forecasts tomorrow's 96 fifteen-minute IEX day-ahead prices with a calibrated range. An optimiser then turns the forecast into the profit-maximising charge/discharge plan, and a backtest on real prices proves the rupee value. The finance layer converts that into IRR/NPV for merchant vs tender vs hybrid revenue. Success means a judge leaves believing "this team knows when a battery in India pays, and proved it on real data."

Surfaces:
- **Landing (scroll story, Persuade):** explains what battery optimisation means on one real day of 96 cells, then the method, the 977-day proof and the business case; it replaces most slides in the demo.
- **Beat the algorithm (game, Experience):** the visitor plans a real day against PeakShift with only yesterday's prices visible, and both plans are scored at the prices that cleared; it shows that the pattern moves, which is why forecasting and optimising pay.
- **Console (Operate):** Market, Tomorrow's plan (re-solved live), Proof, How it thinks, Investment case.

## Positioning
It is decision-focused, not forecast-focused: every model is judged by the rupees its plan earns at actual clearing prices. That is shown as the share of perfect-hindsight profit captured (97.7% for the scenario plan vs 65.8% for a fixed time rule) over 977 out-of-sample days of real Indian exchange data, with an honest baseline ("yesterday's prices" already capture 95.3%).

## Operating Context
Indian power market vocabulary: IEX, DAM (day-ahead market), MCP (market clearing price, ₹/MWh), 15-minute blocks (96 per day), the price cap (₹10,000/MWh; ₹20,000 in 2022), solar-noon trough, evening peak, BESS tenders priced in ₹ lakh/MW/month, VGF (viability gap funding), capex in ₹ crore/MWh. Money is shown in ₹ with Indian grouping (lakh, crore).

## Capabilities and Constraints
- Real data: IEX DAM 15-minute prices, 1 Apr 2022 → 3 Dec 2026 (1,708 days, no gaps).
- Forecast: naive baselines, LightGBM quantile (P10/P50/P90), conformal 80% band, retrained monthly, no look-ahead.
- Optimiser: linear program (PuLP + HiGHS), about 8 ms per day, so it can re-solve live when battery parameters change.
- Backtest: perfect hindsight vs forecast+optimiser vs naive rule, valued at actual prices.
- Finance: NPV, IRR, payback, break-even capex, tornado sensitivities.
- Price-taker assumption: a 1 MW battery does not move the market price.
- Not built: ancillary services, real-time market trading, degradation physics beyond a ₹/MWh wear cost, auth.

## Brand Commitments
Name: **PeakShift** (confirmed). Voice: plain, numerate, honest about caveats, like a trading desk briefing, not a crypto pitch.

## Evidence on Hand
- `data/processed/dam_15min.parquet`, `forecast_dam.parquet`, and `proof.json`: every number shown must come from these.
- Assumptions to label as such: battery spec, capex (₹0.75 Cr/MWh default; blog figures of ₹1.5–1.8 Cr/MWh are unverified), tender tariff (₹1.8–2.4 lakh/MW/month, 2026 auctions), wear cost, discount rate.
- None: customers, pilots, testimonials, partnerships. Never fabricate them.

## Product Principles
1. Every claim is a measured number with its baseline beside it.
2. Show the decision, not just the forecast: rupees earned at actual prices.
3. Honesty is the moat: surface caveats (yesterday's prices are a strong baseline; price-taker assumption).
4. Live, not canned: the optimiser re-solves in front of the audience.
5. Readable from the back of a room: large numbers, few of them.

## Accessibility & Inclusion
It is presented on a projector, so it needs high contrast and legibility at a distance. Colour must not be the only carrier of charge vs discharge.
