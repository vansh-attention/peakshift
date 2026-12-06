---
name: PeakShift
description: Battery dispatch on India's day-ahead power market, set in a clean-room science editorial (light grotesk, mono labels, deep-teal planes, hairlines).
colors:
  ground: "#FCFCFC"
  ground-sunk: "#F7F7F7"
  wash: "#E9E9E9"
  ink: "#1A1A1A"
  ink-2: "#333333"
  muted: "#5E5E5E"
  quiet: "#858585"
  hairline: "#B0B0B0"
  hairline-soft: "#DBDBDB"
  abyss: "#001F24"
  deep-teal: "#00525F"
  teal: "#267C86"
  mist-teal: "#96C1C5"
  coral: "#E76E50"
  coral-ink: "#B4472B"
  ochre: "#8A6D1F"
typography:
  display-xl:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "clamp(3.5rem, 6.2vw, 6rem)"
    fontWeight: 300
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  display:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "clamp(2.75rem, 4.2vw, 4rem)"
    fontWeight: 300
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 300
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 300
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  figure:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "clamp(4rem, 7vw, 7.5rem)"
    fontWeight: 250
    lineHeight: 1
    letterSpacing: "-0.03em"
  lead:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 350
    lineHeight: 1.35
    letterSpacing: "-0.005em"
  body:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "Geist Mono Variable, Geist Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.02em"
  numeric:
    fontFamily: "Geist Mono Variable, Geist Mono, ui-monospace, monospace"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0em"
rounded:
  none: "0px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
  s7: "48px"
  s8: "64px"
  s9: "96px"
  s10: "128px"
components:
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  button-ghost-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  button-ghost-on-dark:
    backgroundColor: "transparent"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  button-solid:
    backgroundColor: "{colors.abyss}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "12px 18px"
  button-solid-hover:
    backgroundColor: "{colors.deep-teal}"
  topbar:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    height: "64px"
  stat-cell:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.figure}"
    padding: "48px 32px"
  stat-cell-plane:
    backgroundColor: "{colors.deep-teal}"
    textColor: "{colors.ground}"
    typography: "{typography.title}"
    padding: "48px 40px"
  tag:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "6px 10px"
  day-cell:
    backgroundColor: "{colors.wash}"
    rounded: "{rounded.none}"
---

# Design System: PeakShift

> Status: **target system, written before the build** at the user's request (re-theme in the visual language of scimplify.com). The re-theme build follows `PLAN.md`; after the finish review, `/impeccable document` refreshes this file from the shipped CSS and writes `.impeccable/design.json`. Until then the shipped app still wears the old Crouwel-grid look (`web/src/index.css`).

## Overview

**North star: the clean-room briefing.** PeakShift should feel like a serious industrial-science company explaining a hard mechanism with calm: lots of near-white air, a light-weight grotesk set very large, monospaced capitals for every label and control, hairlines instead of boxes, and deep-teal planes that carry the moments that matter. Data is the imagery: the 96-cell trading day is the hero object, framed like a specimen in a viewfinder, not decorated.

The language is taken from scimplify.com (observed 5 Dec 2026, captures in `.impeccable/reference/scimplify/`): light display weights at 250–300 with tight tracking, Geist Mono uppercase for nav, labels and buttons, 0px radius everywhere, 0.8px hairline borders, a deep teal-navy primary, a teal gradient field, a corner-bracket "viewfinder" frame, a stat band of hairline cells with one solid teal cell, and mono tag labels with arrows. PeakShift takes the **grammar**, not the brand: no Scimplify logo, wordmark, copy, photography or boxed-letter mark.

What it refuses: the old visible construction grid on every page, chamfered display type, pixel-matrix numerals, the black rail with a parallelogram tab, and the energy-SaaS default of white KPI cards with a blue line chart.

Modes: the landing story is **Persuade** (presented live on a projector, clicker-driven), the console is **Operate** (scan, compare, re-solve), the game is **Experience**. One system serves all three; the landing gets the dark field and the big reveals, the console gets the hairline modules and restraint.

## Colors

Strategy: **Restrained with committed planes.** Neutrals carry 85% of every screen; deep teal owns whole regions at the story's turning points (hero field, how-it-works field, the capture plane, the closing CTA); coral is reserved for selling and the price cap and is never decoration.

### Primary
- **Abyss** (`abyss`): the darkest teal-navy. Dark fields (hero, closing CTA), solid buttons, the PeakShift series where it must read as "the answer".
- **Deep teal** (`deep-teal`): solid planes (the capture stat cell, the active strategy row), hover of solid buttons.
- **Teal** (`teal`): charging (buy) cells, the PeakShift line on light ground, active-state marks. 4.75:1 on ground, so text in teal is 14px+ only.
- **Mist teal** (`mist-teal`): the forecast band fill, gradient-field tops, text on abyss (8.8:1).

### Secondary
- **Coral** (`coral`): discharging (sell) cells and the price-cap marker. Fills only; never body text.
- **Coral ink** (`coral-ink`): coral as text or thin line on light ground (5.3:1).

### Tertiary
- **Ochre** (`ochre`): the third series in comparisons ("yesterday's prices"), so three lines never rely on two teals.

### Neutral
- **Ground** `ground` is the page; **ground-sunk** `ground-sunk` fills sunken bands and the console canvas; **wash** `wash` is an empty day cell.
- **Ink** `ink` for all text and the hindsight reference line; **ink-2** for secondary headings.
- **Muted** `muted` (6.3:1) is the floor for any secondary text on the projector; **quiet** `quiet` (3.6:1) is for non-text only (inactive tick marks, the fixed-rule baseline line) or text ≥24px.
- **Hairline** `hairline` draws module borders, cell borders and chart axes at 0.8px; **hairline-soft** for chart gridlines.

### Price ramp (data)
Cleared prices shade the day cells on a **neutral** seven-step ramp, so the two action colours stay unambiguous: `#F7F7F7 → #E9E9E9 → #DBDBDB → #B0B0B0 → #858585 → #5E5E5E → #333333` (cheap → dear). Capped blocks add a 4px coral top bar.

### Named Rules
- **Two actions, two hues.** Teal means buy/charge, coral means sell/discharge, everywhere (grid, game, legends, bars). Buy cells are also hatched (45°, teal on mist), sell cells solid, so colour is never the only carrier.
- **Planes are earned.** A solid teal plane appears at most once per viewport, on the single figure that answers the screen's question.
- **No opacity dimming.** Unselected items dim by colour (`muted`/`quiet`), never by opacity: the projector washes out alpha.

## Typography

Geist (variable, 100–900) for everything that is read; Geist Mono (variable) for everything that is a label, control, unit or table figure. Both are OFL and bundled with `@fontsource-variable/*`, so the app stays offline. Geist stands in for Scimplify's Aspekta (also OFL); swapping in Aspekta later is a two-line change in `index.css` if its woff2 files are added to the repo.

### Hierarchy
- **display-xl / display**: landing claims ("Buy the noon. Sell the evening.") and console page titles. Weight 300, tight negative tracking, sentence case, never bold.
- **headline / title**: section heads, exhibit titles that state the finding.
- **figure**: the big numbers (₹ earned, 97.7%, IRR). Weight 250, tabular figures, unit set in `label` beside or under it ("₹ / DAY", "OF HINDSIGHT").
- **lead / body**: explanations. Weight 350–400; light 300 only at 32px and above, because thin strokes vanish on a projector.
- **label (mono, uppercase)**: nav, buttons, units under figures, axis labels, legends, table headers, tags, source lines. Never as a kicker above a heading (craft-floor ban). 14px minimum (projector rule).
- **numeric (mono)**: table and readout figures where columns must align.

### Named Rules
- **Light large, regular small.** Weight falls as size rises: 250 at figure size, 300 at display, 400 at body. Nothing below 20px is lighter than 350.
- **Mono is the voice of the instrument.** Any text that names, measures or operates is mono uppercase; any text that argues is the grotesk in sentence case.
- **The finding is the title.** Exhibit titles state what the chart shows, with the computed number in it.

## Layout

- **Frame:** 12-column grid, 48px outer gutter at ≥1280px (32px at 1024), 24px column gap, max content width 1680px. Sections are separated by space (96–128px on the landing, 48–64px in the console), not rules.
- **Landing board:** the existing cell-unit board (`--c`, 35 × 20 cells) stays as the internal placement system, but its gridlines are no longer drawn; only the 96-cell day grid shows lines.
- **Console:** top bar (64px) + a two-zone page: the working area (8 cols) and a notes column (4 cols) holding the stat cells. At ≤1366px the notes column is 340px.
- **Stat band:** a row of equal hairline cells; the first (or the answering) cell is the solid plane carrying a one-line claim in `title`, the others carry `figure` + `label`.
- **Rhythm:** more space above a heading than below it (2:1). One spacing scale (`spacing` tokens) everywhere.
- **Breakpoints:** 1920 (stage), 1366 (projector laptop), 1024 (fallback). The landing must fit 1000 × 720 without clipping a claim.

## Elevation & Depth

Flat. No shadows anywhere. Depth comes from three things only: (1) a dark field behind light content (hero, closing CTA), (2) the **teal gradient field** (`linear-gradient(180deg, #DCEAEB 0%, #96C1C5 45%, #267C86 100%)`) behind the how-it-works track, (3) a sunk band (`ground-sunk`) behind dense console modules. A focused object can sit on a soft radial glow on dark fields (`radial-gradient(closest-side, rgba(150,193,197,.35), transparent)`), never on light ground.

## Shapes

Square. `rounded.none` on every element: buttons, cells, inputs, tags, tooltips, sliders' thumbs (square thumbs). Borders are 0.8px `hairline` (1px on retina-less projectors renders the same). The one ornament is the **corner bracket**: 8px square handles (ink or ground) at the four corners of a 0.8px frame, used to frame the single object a screen is about.

## Components

### Buttons
- **Ghost** (default): mono uppercase label, 0.8px ink border, transparent; hover inverts (ink fill, ground text) in 250ms. On dark fields the border and text are ground at 85%.
- **Solid**: abyss fill, ground text, for the one primary action per screen ("OPEN TOMORROW'S PLAN", "RUN"). Hover: deep teal.
- Optional trailing arrow glyph "→" in the label; no icons inside buttons otherwise.

### Chips and tabs
- **Tabs** (strategy pickers, game tools, day chips): mono uppercase text in a row; the active one is ink with a filled 6px square bullet "■" before it, the rest `muted`. No pill backgrounds.
- **Tag** (chart annotations): a small ground-filled box with 0.8px ink border, mono label with a direction arrow ("→ ₹10,000 CAP", "← CHEAPEST 13:00"), placed beside the point it names with a hairline leader.

### Cards / Containers
- **Module**: no card fill; a 0.8px hairline frame or just a top hairline, a title that states the finding (no kicker above it), the exhibit, then a mono source line under it. Padding 24–32px.
- **Bracket frame**: the corner-bracket frame around the hero object of a screen (the day grid on the landing, the plan grid in the console, the game board).

### Inputs / Fields
- **Slider**: 0.8px hairline track, teal filled segment, a square 14px ink thumb; the live value sits right of the label in `numeric`.
- **Select / date**: hairline box, mono value, chevron "⌄".
- Focus: 2px `teal` outline, 2px offset, square.

### Navigation
- **Top bar** (console and landing): ground fill, hairline bottom border, wordmark left ("PeakShift" in Geist 500 18px with a 2-cell mark: one teal hatched cell, one coral cell), mono uppercase nav items centre-right, one ghost CTA far right ("PLAY THE GAME" in the console, "OPEN THE CONSOLE" on the landing). Active item: ink + "■" bullet; others `muted`. On the landing hero the bar is transparent with ground text, and turns solid ground after the hero.
- **Beat counter** (landing): mono "05 / 16" with a thin progress hairline under the bar.

### Day grid (signature)
The 24 × 4 grid of 96 cells is the product's specimen. Cells are square, separated by 0.8px hairline gaps, filled by the neutral price ramp; buy cells hatched teal, sell cells solid coral, trimmed cells crossed in `ink`. Hour ticks below in mono, quarter labels left in mono. It always sits inside a bracket frame.

### Stat band (signature)
Used for the proof (97.7% / 95.3% / 65.8%), the plan's ₹ (plan / fixed rule / hindsight) and the business case (IRR merchant / tender). One plane cell carries the claim or the winning figure; the comparison figures sit in hairline cells in `figure` weight 250 with mono labels.

### Hero layout (landing)
Near-black field (`--black` #0A0A0A), white claim, grey third line and lead. One centred column on the viewport's centre line (not the board's, which snaps to whole cells): the lockup (mark + name, ~0.62 cell, the bar's wordmark steps out while it shows), the claim (1.8 cells, 3 lines), the lead (60ch, balanced), the two actions; the scroll cue sits centred at the foot of the frame. The day grid and its axes wait off stage until the first price (step b1).

### Hero battery (landing, background film)
The 20 ft battery container as a minimal three.js drawing (`web/src/landing/Battery3D.tsx`) behind the whole hero, like a background video: the container's twelve edges and 96 module slabs, two rows of racks eight high, turning a full orbit every 60 s while the slabs play the story day's plan in a 24 s loop (charged level rises while it buys, falls while it sells). Fitted over a whole turn to 90% x 74% of the frame, centred. Dimmed by colour, mixed in sRGB toward the black: edges `ground` 70% toward black, charge `mist-teal` 68% toward black, so the grey third line keeps 3:1 and the lead 4.5:1 over the brightest slab face. A filling slab is mixed premultiplied, so it never flashes brighter than empty or charged. Reduced motion: one still frame.

### Charts
Hand-built SVG (d3-scale/d3-shape), on ground. Axes and gridlines `hairline-soft`, tick labels mono 14px `muted`, no chart frame. Series roles: PeakShift `deep-teal` 2.5px; hindsight `ink` 1.5px dashed 4 3; yesterday `ochre` 1.5px; fixed rule `quiet` 1.5px. Direct end labels in mono (no legends where labels fit). Forecast band: `mist-teal` at 45% with the P50 dashed `deep-teal`.

### Motion
- Transitions 250ms `cubic-bezier(0.16, 1, 0.3, 1)` for hover/state; claims and cell states fire as CSS transitions on step change (unchanged mechanism).
- **Ink reveal:** a landing claim's words settle from `hairline` to `ink` colour (not opacity), staggered, when their step arrives. Time-based, never scroll-scrubbed, so a clicker jump lands on fully inked text.
- **Bracket settle:** on a step change the bracket frame eases to the new focus rectangle (transform only).
- **Field turn:** the page background crossfades ground ↔ abyss ↔ gradient field between stages.
- Reduced motion: every step shows its end state; no reveals.

## Do's and Don'ts

### Do:
- **Do** let one object own each viewport: the day grid, one chart, or one stat band, framed by brackets.
- **Do** set every label, unit, control and axis in Geist Mono uppercase at 14px or more.
- **Do** keep teal = buy and coral = sell on every surface, with the hatch as the second carrier.
- **Do** state the computed finding in exhibit titles and keep every number coming from the API.
- **Do** check text contrast on the projector palette: `muted` is the lightest text colour below 24px.

### Don't:
- **Don't** copy Scimplify's logo, wordmark, photography, copy or boxed-letter mark; take the grammar only.
- **Don't** draw the old construction grid behind pages, or use chamfered display faces or pixel-matrix numerals.
- **Don't** round anything, add shadows, glass, or gradient text.
- **Don't** use coral for anything except selling and the cap; don't use teal for anything decorative on data screens.
- **Don't** use weight 300 below 32px or dim with opacity.
