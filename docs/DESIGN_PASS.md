# Design pass — 2026-12-29

Audited every interface file in the repo (`index.html`, `app.html`, `features.html`, `analytics_dashboard.html`, `static/app.js`, `static/analytics_dashboard.js`, `static/index.css`, `static/app.css`, `static/features.css`, `static/analytics_dashboard.css`) against Henry's 29 Dec design bar (`docs/ui-references.md`), unslop parts 1–5, the taste rules and the dark-mode rules. Baseline: `main` at `7c01620`. Branch: `design/beautiful-ui-pass`. Screenshots at 390×844: `renders/OPEN-74/before-*` and `after-*`.

## Design bar — what changed on each screen

| Screen | Before | After | Bar / rule |
| --- | --- | --- | --- |
| `index.html` hero | Small heading, paragraph, two buttons, then a rainbow storage card (blue/purple/pink/green dots + 4-colour treemap) | Hero headline with one accent word ("eating"), then one anchor card: 47% ring gauge + **473** numeral + four single-hue bars (33/30/24/13%) | Anchor, one accent, big numerals, parts 1–5 |
| `index.html` sections | "What it does" cards with grey tiles; "Also included" big card with green checks; rainbow treemap; pricing card; FAQ cards with shadow-md | Calm ground `--bg`, 3 ui-cards with accent icon tiles, compact "Also included" with accent checks, "MIT" numeral pricing card, flat FAQ rows | One accent, delete extra text, part 6 (badges for exceptions) |
| `app.html` phone | Heading + four equal stacked buttons; no storage figure, no visible scan action (scan lived in the hidden desktop nav) | Anchor card: ring gauge + big used-GB numeral + "Scan drive" pill; quick actions become one full-row list with icon tiles, chevrons and a single accent primary row | Anchor, big numerals, part 8 full-row target, part 3 one primary |
| `app.html` onboarding | None | First-run dialog: "What's eating your drive?" → payoff preview from `/api/v1/scan/latest` → "Where should we look?" (folder asked late) → "You're all set" → three value pages (Storage map, Duplicates and large files, Recycle Bin first) → Start scan opens the scan dialog; Skip/Escape marks it done | Onboarding playbook 1–5 |
| `app.html` treemap | 8 rainbow Tailwind colours (blue/green/purple/orange/red/teal/indigo/pink) | One hue in five tints (`ui-tint-1..5`); dark mode switches to five darker tints with `#e6e9f0` text | One accent colour, dark rules 4/5 |
| `features.html` storage map | 10-colour treemap inside a glass-nav wrapper; "197 GB used" small at right | One anchor card: **197** numeral, single-hue treemap with labels on the big tiles, same aria labels/titles | Anchor, one accent, big numerals |
| `features.html` discovery + cleanup | Grey cards, blue icon circle, grey button | Calm ui-cards, accent icon tile, pill CTA, single ground | One accent, soft shadows |
| `analytics_dashboard.html` | Grey-900 dark ground, small text-2xl metrics, blue/green/purple/orange doughnut, blue/green/red/pink table accents | Tinted ground, four metric cards with text-4xl numerals and accent icon tiles, single-hue line chart and doughnut, plain table with one amber "Partial" badge (exception), big prediction numeral | Anchor, big numerals, one accent, dark rules 1–9 |
| Dark mode (all pages) | Neutral `#0a0a0a`/`#07090e` ground, pure white text, 700–800 headings, bright blue accent, neutral-800 cards | Tinted `#0a0f18` ground, lighter `#121a28` cards, `#e6e9f0` (~90%) text, 700 dark headings, softened `#8fb0ff` accent with dark text on pills, inset light top edge on cards | Dark rules 1–8 |

## Taste / unslop checks kept
- `tests/css_utility_coverage_test.js`: every class used by `app.html`/`static/app.js` has a rule (new utilities mirrored in `app.css`).
- Contrast tests (API-key dialog, primary buttons, treemap, storage header, progress, placeholders, file list): unchanged rules kept; the treemap test now pins the single-hue tint palette — black text ≥ 4.5:1 on every light tint (4.67–14.80:1) and `#e6e9f0` ≥ 4.5:1 on every dark tint (4.75–11.23:1).
- Category icons stay emoji: the icon-name contract test pins them; replacing them with an SVG set is deferred (see the decisions log).
- No inline `onclick`, no nested modals, no layout shift (ring, numerals, skeletons keep their boxes).

## Verification
- `node --test tests/*.js` → 56 pass, 0 fail.
- `pytest -q` → 151 passed in 8.38 s.
- Playwright at 390×844 (Chromium, dock): before/after for all four pages in light and dark, plus onboarding goal, payoff, value page and the scan-dialog handoff; no page errors.

