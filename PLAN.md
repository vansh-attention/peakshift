# Plan: re-theme PeakShift in the Scimplify language

Goal: replace the Crouwel-grid look with the clean-room science editorial in `DESIGN.md` (light grotesk, mono labels, deep-teal planes, hairlines, bracket frames), across landing, console and game, without changing content, data, routes, presenter keys or the scroll director. Architecture and file map: `ARCHITECTURE.md` §4.5.

Reference captures of scimplify.com: `.impeccable/reference/scimplify/01-hero.jpg`, `02-stat-band.jpg`, `03-bracket-frame-teal-field.jpg`, `04-teal-gradient-reveal.jpg`.

## Ground rules
- Work on a branch (`retheme/scimplify`) off `checkpoint/landing-game`; keep `web/dist-known-good` untouched as the demo fallback until the new build passes review. Ask before any commit or push.
- Token-first: no hex outside `tokens.css` and `lib/theme.ts`.
- Each phase ends with `npm run build` green and one screenshot pass; no per-tweak captures.
- If time runs short, ship phases 1–4 (tokens, primitives, shell, landing). The console and game inherit most of the look from tokens alone.

## Phase 0: setup (10 min)
- [ ] Branch; `npm i @fontsource-variable/geist @fontsource-variable/geist-mono`; remove Archivo, Archivo Narrow, Chakra Petch after phase 1.
- [ ] Baseline screenshots of the current build (landing beats hero/cap/battery/proof/cta, Plan, Proof, game) for before/after.

## Phase 1: tokens and base (30 min)
- [ ] Split `index.css` into `styles/tokens.css`, `styles/base.css`, `styles/primitives.css`, `styles/shell.css`; import them from `main.tsx`.
- [ ] `tokens.css`: every colour, type role, spacing step and motion value from the `DESIGN.md` frontmatter. Keep old token names as aliases for one phase (`--blue: var(--teal)`, `--charge: var(--teal)`, `--discharge: var(--coral)`, `--cap: var(--coral)`, `--display`/`--sans: var(--font-sans)`, `--narrow: var(--font-mono)`), so nothing breaks mid-way.
- [ ] `base.css`: remove the graph-paper `body` background; ground `#FCFCFC`; Geist 400 16px body; teal focus ring; square scrollbars in `hairline`.
- [ ] Price ramps in `landing.css` (`--r0…--r4`, `--l0…--l4`) and the game's shade ramp → the neutral seven-step ramp; `--buy` hatch → teal on mist; band fill → mist teal 45%.

## Phase 2: primitives (45 min)
- [ ] CSS: `.btn` (ghost, solid, on-dark; 0.8px border, mono uppercase, 250ms invert), `.meta` (mono caption/source line, never above a heading), `.tag` (with arrow), `.tabs` (■ active bullet), `.module` (hairline frame + finding title + mono source line), `.bracket` (four 8px corner handles via pseudo-elements on a wrapper plus two spans), `.stat-band` / `.stat-cell` / `.stat-cell--plane`, `.slider` (square thumb).
- [ ] React: `components/Bracket.tsx`, `components/StatBand.tsx`, `components/Figure.tsx` (same props as `GridNumber`: value, tone, placeholder; renders light tabular numerals + mono unit), `components/Tag.tsx`, `components/TopBar.tsx`.
- [ ] `lib/theme.ts`: series colours and ramps read once from the tokens (`getComputedStyle`), with typed roles: `peakshift`, `hindsight`, `yesterday`, `rule`, `buy`, `sell`, `cap`, `band`.

## Phase 3: shell and navigation (30 min)
- [ ] `App.tsx`: replace the black left rail with `TopBar` (wordmark + 2-cell mark, mono nav with ■ active, data-range note moves to a footer line, ghost "PLAY THE GAME"). Console page = 12-col grid, notes column 4 cols (340px at ≤1366).
- [ ] `.page-head` → `display` title with the mono meta line right-aligned on the baseline (no kicker above the title); drop the blue 2px underline.
- [ ] Landing uses the same `TopBar` (transparent over the hero, solid after), with the beat counter `05 / 16` in mono and a progress hairline; remove `GridNumber` from the bar.

## Phase 4: landing story (90 min)
- [ ] Hero beat: abyss field with a soft mist-teal radial glow; claim in `display-xl` ground colour, third line in mist teal; the 96-cell day grid in a ground-coloured `Bracket`; ghost-on-dark buttons. Field turns to ground at the prices beat.
- [ ] Claims: `display` weight 300; ink-reveal of words when the step arrives (`landing/Ink.tsx`; colour from `hairline` to `ink`, time-based, not scroll-scrubbed); body in `lead`.
- [ ] Day grid: hairline cell gaps, neutral price ramp, teal hatch buy, coral sell, coral 4px cap bar; mono hour ticks; always in a `Bracket` that settles between beats.
- [ ] Figures (96, spread, 21/96, ₹ running, 3^96): `Figure` + mono unit label instead of `GridNumber`.
- [ ] Chart annotations (cheapest block, cap line, playhead readout): `Tag` with arrows.
- [ ] How-it-works track (c1–c3): teal gradient field; the three step words "Forecast / Plan / Settle" in `display-xl`, the exhibit in a ground panel.
- [ ] Proof beat (e1): `StatBand`: deep-teal plane cell "Works on days it has never seen." + 97.7% / 95.3% / 65.8% cells. e2 cumulative chart with the series roles.
- [ ] Business beat: IRR bars in teal vs hurdle line in ink; NPV flip as a stat band.
- [ ] CTA: abyss field, ground panel with large wordmark, solid "OPEN TOMORROW'S PLAN", ghost "PLAY AGAIN", data range in mono.

## Phase 5: console screens (60 min)
- [ ] Plan: controls row as mono labels + square sliders; plan grid in a `Bracket`; notes column becomes a vertical `StatBand` (plan ₹ as the plane, fixed rule and hindsight as hairline cells); strategy bars → `.tabs`-style rows with ■ for the painted strategy; hover readout → `Tag`.
- [ ] Market, Proof, Thinks, Invest: `Exhibit` → `.module` (finding title, hairline, mono source line; no exhibit numbers or kickers). Charts adopt `lib/theme.ts` roles; heatmap uses the teal sequential ramp (it is a magnitude, not an action).
- [ ] Replace remaining hex literals in `components/*.tsx` with theme roles (grep `#[0-9a-f]{3,6}` must return only `tokens.css` and `theme.ts`).

## Phase 6: game (45 min)
- [ ] Tools (Buy / Sell / Erase, presets, day chips) → `.tabs` + ghost buttons; Run → solid button.
- [ ] Board in a `Bracket`; trimmed cells crossed in ink; SoC meter as a hairline bar with teal fill.
- [ ] Results → `StatBand` (you / PeakShift / hindsight / rule), verdict line in `title`.

## Phase 7: verify and finish (45 min)
- [ ] `npm run build`, `npm run lint`, `pytest -q` (backend untouched, but run it).
- [ ] `impeccable first-viewport` captures at 1920×1080, 1366×768, 1024×720 for landing hero, Plan, Proof and game, into `.impeccable/review/`; walk every beat with PgDn at 1366 (the projector size); check reduced motion.
- [ ] Contrast spot-check: text colours only `ink`, `ink-2`, `muted`, `teal` (≥14px), `coral-ink`, `ground` on dark; no opacity dimming.
- [ ] `impeccable detect --json` on changed files; fix mechanical findings.
- [ ] Finish review (`impeccable-finish-reviewer`) against the direction contract in `.impeccable/surfaces/web-src-app-tsx.md`; one fix round.
- [ ] `/impeccable document` refreshes `DESIGN.md` from the shipped CSS and writes `.impeccable/design.json`.
- [ ] Update `specs/ui.md` rules that name the old world (gridline `#d3dced`, GridNumber, rail widths); refresh `web/dist-known-good` only after the user plays through once.

## Estimate and order
About 6 hours of focused work; phases 1–4 (about 3.5 h) carry most of the visible change. Phases 4, 5 and 6 can run in parallel once phase 3 lands (separate files: `landing/*`, `screens/* + components/*`, `game/*`).

## Open decisions (need the user)
1. **Photography:** Scimplify's hero is a full-bleed photograph. Default plan uses no photo (the abyss field + the day grid as the image). Alternative: one licensed photo of a grid battery yard or transmission line at dusk, duotoned teal, bundled locally with its source and licence recorded.
2. **Exact typeface:** Geist (bundled from npm) by default. Scimplify's Aspekta is OFL too, but it is not on npm; using it means downloading its woff2 files from the author's GitHub into the repo.
3. **Timing:** the demo freeze in `HACKATHON.md` is 20:00 today. Re-theming the whole app before the freeze is a risk; the safe cut is phases 1–4 with `dist-known-good` as the fallback.
