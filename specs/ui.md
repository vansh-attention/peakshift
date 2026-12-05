# Spec: UI (demo path)

Read DESIGN.md (visual system) and specs/api.md (data). The user is the IIM Buildathon judges on a projector: legibility at distance, few big numbers, every figure sourced.

1. **Opening / Market**: the real 96-block price curve for the latest day (trough and cap spike visible), the month × hour heatmap, and the share of blocks at the price cap. One line of problem copy; enter the plan.
2. **Tomorrow's plan** (`/api/day`):
   - Date picker (forecast range) and battery controls (power, energy, RTE, cycles, wear). Changing a control re-solves live (debounced about 120 ms) with no layout jump.
   - Chart: actual MCP line, 80% conformal band, P50 dashed. Charge bars and discharge bars, told apart by fill pattern as well as colour. SoC line.
   - Figures: ₹ for PeakShift plan / naive rule / perfect hindsight / yesterday-as-forecast, and capture % for each.
   - States: loading (keep the previous chart, dimmed), no forecast for the date (perfect + naive only, with a note), error.
3. **The proof** (`/api/proof`):
   - Cumulative ₹ for the strategies over the out-of-sample period, plus headline capture with its 95% CI.
   - Model leaderboard (MAE, pinball, coverage, rank metrics), DM test, regime split, honest caveats.
4. **How it thinks**: pipeline diagram (data → features → LightGBM quantiles → conformal → LP → valuation at actual) with real numbers on each node, feature importance, ablation.
5. **Investment case** (`/api/finance`): capex, VGF, merchant ₹/MW-yr (defaults to the backtest value), tender tariff, contracted share, discount rate → IRR/NPV/payback for merchant / tender / hybrid, cash flows, tornado, break-even capex.

**Rules:**
- No hard-coded result numbers: everything comes from the API.
- Works offline: fonts are bundled, nothing is loaded from a CDN.
- Colour is never the only carrier of meaning.
