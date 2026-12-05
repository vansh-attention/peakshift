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

<!-- impeccable:design-map -->
Name: PeakShift
Colors: ground #FCFCFC, ground-sunk #F7F7F7, wash #E9E9E9, ink #1A1A1A, ink-2 #333333, muted #5E5E5E, quiet #858585, hairline #B0B0B0, hairline-soft #DBDBDB, abyss #001F24, deep-teal #00525F, teal #267C86, mist-teal #96C1C5, coral #E76E50 (+2 more in the frontmatter)
Fonts: Geist Variable (display-xl, display, headline, title, figure, lead, body); Geist Mono Variable (label, numeric)
Spacing: s1 4px, s2 8px, s3 12px, s4 16px, s5 24px, s6 32px, s7 48px, s8 64px, s9 96px, s10 128px
Radius: none 0px
Don't:
- Don't copy Scimplify's logo, wordmark, photography, copy or boxed-letter mark; take the grammar only.
- Don't draw the old construction grid behind pages, or use chamfered display faces or pixel-matrix numerals.
- Don't round anything, add shadows, glass, or gradient text.
- Don't use coral for anything except selling and the cap; don't use teal for anything decorative on data screens.
- Don't use weight 300 below 32px or dim with opacity.
Do:
- Do let one object own each viewport: the day grid, one chart, or one stat band, framed by brackets.
- Do set every label, unit, control and axis in Geist Mono uppercase at 14px or more.
- Do keep teal = buy and coral = sell on every surface, with the hatch as the second carrier.
- Do state the computed finding in exhibit titles and keep every number coming from the API.
- Do check text contrast on the projector palette: `muted` is the lightest text colour below 24px.
Map: PLAN.md
Map: web/src/index.css
Map: .impeccable/reference/scimplify/
Full: .impeccable/design-full.md (read a section when you need its detail)
