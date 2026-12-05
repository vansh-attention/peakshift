# Spec: UI (demo path)

Read DESIGN.md (visual system) and specs/api.md (data). The audience is the IIM Buildathon judges on a projector: legibility at distance, few big numbers, every figure sourced and computed live.

## Routes
| Hash | Screen | Notes |
|---|---|---|
| empty or unknown | Landing scroll story | No rail. `ReactLenis root` smooth scroll, only here (unmounts on the way to the console). `?nolenis` falls back to native scroll; `?beat=<key>` opens on a beat. |
| `#play` | The game alone | |
| `#market` `#plan` `#proof` `#thinks` `#invest` | Console | Rail on the left; the brand returns to the landing. `#plan?d=YYYY-MM-DD` deep link. |

`meta` and `proof` are fetched once in `App.tsx`. The scroll resets to the top on a route change.

## Landing (`screens/Landing.tsx`, `landing/*`)
A 35 × 20 board of `--c` cells (`--c` = the largest whole pixel that fits, 22–60px), centred; everything is placed in cell units. Sticky pins; one director (`lib/scroll.ts`) writes `data-step`, `--sp` and `--p` onto the DOM, so React never renders per frame. Scroll scrubs only data (curve draw, playhead, battery fill, running ₹, cumulative lines); claims and cell states fire as CSS transitions, so a clicker jump always lands on a clean end state.

| Beat (key) | Claim | What happens |
|---|---|---|
| hero | Buy the noon. Sell the evening. Decide a day early. | Empty 96-cell day, buy/sell/wait vocabulary |
| prices (b1) | Tomorrow is sold in quarter-hours. | Cells fill in time order; figure 96 |
| shades (b2) | Each cell is a price. | Price shades; the curve draws; figure: the day's spread |
| solar (b3) | Solar floods noon. | Cheapest blocks outlined; trough marker |
| cap (b4) | Peaks hit the cap. | Cap blocks barred; cap count; share of capped blocks since 2022 |
| battery (b5) | A battery moves energy through time. | Main scrub: playhead, buy/sell fills, 8-slab battery, running ₹ to the hindsight total |
| early (b6) | But you must choose a day early. | Forecast shades, dashed plan, 80% band; number of possible plans (3^96) |
| optimise (b7) | That choice is battery optimisation. | PeakShift's scenario plan, its ₹ and capture, beside the 977-day figure |
| forecast / plan / settle (c1–c3) | Forecast the range. / Plan for every scenario. / Settle at what cleared. | Horizontal track: band chart + MAE and coverage; scenario strips + measured solve time; 977-day wall |
| game | Beat the algorithm | The game, not pinned |
| proof (e1) | It works on days it has never seen. | Orange plane 97.7% beside 95.3% (yesterday) and 65.8% (fixed rule); bridge line: the story day vs all days |
| adds-up (e2) | Every day adds up. | Cumulative ₹ lakh lines; +₹/day vs the rule and vs yesterday, with intervals |
| business | The plan decides if it pays. | IRR bars (one cell = one point) against the 11% hurdle; NPV flip; assumptions footnote |
| cta | Tomorrow's plan, live. | Open the console / play again / back to start; data range from `meta` |

**Presenter keys** (`landing/usePresenter.ts`): PgDn / → next beat, PgUp / ← previous, Home / End. While the game is not on screen: ↓ / ↑ step beats, 1–9 jump, G game, P proof, C console. F5 is swallowed. Keys are ignored only while a text input has focus; the game (`[data-own-keys]`) claims its own letters and digits in a capture listener while it is on screen, so a focused game button never blocks the clicker. A GridNumber counter (`06/16`) sits in the top bar; clicking it advances.

**Failure states:** with reduced motion every step shows its end state. If the API is down the claims still read, GridNumbers show an empty matrix, and a "Data offline" stamp appears.

## Game (`game/*`)
- Paint a real day's 96 cells (Buy / Sell / Erase, or presets: copy yesterday's best hours, noon → 6 pm). Shading shows **yesterday's** prices, the information PeakShift had; actual prices are not sent until Run.
- Each painted cell runs at full power; the physics trims it (battery full, empty, or cycle limit), and trimmed cells are hatched with the reason. Energy left at midnight is worth ₹0.
- Run: PeakShift's sealed grid opens and a 7 s playhead reveals each actual price; two running ₹ counters. Esc skips; reduced motion shows the result at once.
- Results: you / PeakShift / perfect hindsight / fixed rule, all scored by the same server function (`/api/simulate`), then the 977-day line.
- Keys while visible: B S E, D, C, R (run / replay), 1 2 3 0 day chips, Esc. The grid locks page scroll while painting.

## Console
1. **Market:** the latest day's 96-block curve (trough and cap marked), month × hour heatmap, share of capped blocks. Its button opens Plan on that day.
2. **Tomorrow's plan** (`/api/day`): opens on `meta.demo_day` (or `?d=`). Controls re-solve live (40 ms debounce). The 96-cell grid comes first, with dashed frames around the fixed rule's buy and sell windows (derived from `plans.naive_rule`); hovering a cell drives a readout plate (block, time, cleared price, action) and a marker on the price chart below. The notes column shows the selected plan's ₹ as a GridNumber, the earned gap over the fixed rule on the orange plane, and strategy bars (share of hindsight, sorted; click to paint the grid).
3. **The proof** (`/api/proof`): exhibit titles state the finding (computed). Cumulative ₹ lakh (hindsight, PeakShift, yesterday, fixed rule) with coloured end labels; 97.7% GridNumber; +₹/day over the rule on the plane; leaderboard, forecast accuracy, band coverage, regimes, caveats.
4. **How it thinks:** pipeline with measured numbers, feature importance, ablation.
5. **Investment case** (`/api/finance`): defaults shared with the landing (`lib/assumptions.ts`), so the IRRs match; merchant revenue adopts the backtest value when the proof arrives, unless the slider was moved.

## Rules
- No hard-coded result numbers: everything comes from the API. Allowed literals: 96, 15, 24 and labelled assumptions.
- Works offline: fonts are bundled, nothing is loaded from a CDN.
- Colour is never the only carrier of meaning (buy cells are hatched, trimmed cells crossed, selected rows marked by a bar).
- Projector legibility: gridline `#d3dced`; text never below 14px; unselected items dim by colour, never by opacity; numbers at least 20px. At ≤1366px the rail narrows to 200px and the notes column to 340px.
- Line draw-ins use clip-path wipes (dash offsets break with `vector-effect: non-scaling-stroke`).
