---
version: 1
slug: "web-src-app-tsx"
primary_target: "web/src/App.tsx"
related_targets: ["web/src/screens/Plan.tsx","web/src/screens/Market.tsx"]
---

# Surface: PeakShift demo website (web/)

Scope: the whole demo app: Market (opening), Tomorrow's plan, The proof, How it thinks, Investment case. Mode: Operate (a working console, shown live to IIM Buildathon judges on a projector). Audience, job and proof: see PRODUCT.md. Constraints: offline, one port, no hard-coded results.

## Direction contract

THESIS: A trading day is literally a grid of 96 fifteen-minute cells, so the product is built on a visible construction grid and the numbers are set in grid-built letters. It refuses the energy-SaaS default of white KPI cards with a blue line chart.

OWN-WORLD: White and surface #F5F7FA ground under a faint #E6EBF2 construction grid (36px). Ink #111 and Crouwel blue #0057FF; signal orange #FF4D1A is the single earned accent plane (sell / the cap). Chamfered grid display face (Chakra Petch) for headings and ₹ figures; neutral grotesk (Archivo) for text. Hairline modules with small caps headers, square corners, a diagonal stroke on the primary action, a parallelogram active state in the nav.

STORY: The judge sees the noon trough and the cap spike, watches the battery's 96-cell plan re-solve as sliders move, sees ₹ earned vs naive vs hindsight, then the 977-day proof with intervals and the IRR of merchant vs tender. They believe it was proved on real data.

FIRST VIEWPORT: Plan page: black nav rail on the left with the brand and a parallelogram active state; a controls row; the left two-thirds shows the price chart above the 24 × 4 day grid (teal-blue buy cells, orange sell cells, price shade); the right third shows the plan's ₹ in huge grid-built numerals that rebuild cell by cell on change, an orange "% captured" plane, and dimmed naive/hindsight figures.

FORM: Crouwel grid specimen (catalog challenger, chosen in the bolder round; it led the deal), seed:a455d583f175e8c9. Raises: the focused strategy lifts while the rest dim (streaming wall); a strict hairline module system with header tabs (high-density web); one slider drives the page with a live coordinate readout (variable-font specimen).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
