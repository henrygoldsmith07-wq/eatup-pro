# Design rules — EatUp Pro UI

Source: Henry's 10 UI unslop rules (24 Dec 2026), from @gkurttech's "How to unslop your UI, part 1" — https://x.com/gkurttech/status/2136014514784989589. Every interface in this repo follows them; audit each screen against all ten before shipping UI changes.

1. **No colored left borders.** No coloured accent bar on the left of a card, row, callout or alert. Use spacing, weight, a neutral border or a plain background.
2. **Delete extra text.** Cut every word that does not help the user act or understand: helper sentences that repeat a label, eyebrows, subtitles under headings, "please note", filler.
3. **Never nest modals.** One layer only: a native `<dialog>` opened from the page, an inline status line, a popover or a separate page. Never open a dialog from inside a dialog.
4. **Write plain copy.** Short, concrete, human words. No marketing voice, no exclamation marks, no "file(s)" or "adapter failure(s)". Say what the thing does and what happens next.
5. **Critique it, then delete more.** After the first pass, review the screen like a picky designer and remove what does not earn its place (dead renderers, fake tiers, floating stats, duplicate cards).
6. **Badges are for exceptions.** Status pills only for the unusual state ("Partial", "Not scanned" as plain text). Normal states are plain text.
7. **No layout shift.** Reserve space for async data, charts, lists and banners: fixed chart boxes, skeletons with the final size, a min-height on status lines, stable button labels while loading.
8. **Make the full row clickable.** A list row is one target with hover and focus states, not a small "Details" or "View" button repeated on the right. Destructive single actions (Unprotect) stay an explicit button.
9. **Study real apps.** Neutral surfaces, one accent colour, solid brand fills instead of gradient text/blobs, SVG icons in chrome instead of emoji, one `h1` per page, visible labels instead of hover-only text.
10. **Use one skeleton.** One `.skeleton` style (same radius, same pulse, same neutral tones) across `app.css` and `analytics_dashboard.css`, matching the real content's layout.

## Repo-specific notes

- `app.html` / `static/app.js`: native dialogs (`scanModal`, `confirmDialog`, `apiKeyDialog`) are the only modal layer. Errors that happen while a dialog is open are written to the inline status line, never to a second dialog. The scan dialog's `#scanStatus` keeps a two-line min-height so status text does not resize the dialog.
- `analytics_dashboard.html` / `static/analytics_dashboard.js`: charts live in `.chart-box h-64`; empty states use `.chart-empty` so the card height never changes. Metric values, chart boxes, table rows, the prediction card and the recommendations list all start as `.skeleton` placeholders.
- `index.html` and `features.html` are static pages: no scroll-reveal classes (content is visible without JS), no fake pricing tiers or features that do not exist in the repo.
- Copy changes in `app.html` / `static/app.js` are covered by the `tests/ui_app_*_test.js` suites; update the expected strings there when the copy changes on purpose.
- `tests/css_utility_coverage_test.js` checks that every class referenced by `app.html` / `static/app.js` has a rule in `static/tailwind.css` or `static/app.css`. Add a rule to `app.css` when the compiled stylesheet lacks a utility.

## Design bar (Henry, 29 Dec 2026 — "Build beautiful UI like this in all apps")

Reference pack: `docs/ui-references.md` in the Captain's drive (KILO onboarding, Push, urvak workout home, HephraUI onboarding, First Rep Club, free-trainer 3D, rehanxahmed tea timer, TalktoFit 3D). Every screen is audited against this bar:

1. **One strong visual anchor per screen** — a ring gauge with one big numeral (or a physical object); everything else quiet.
2. **One accent colour per screen** on a calm ground — `--accent` (#2f6bff light, #8fb0ff dark) and its single-hue tints; semantic green/red only on the action they mean.
3. **Big numerals**, one accent word in the headline, one short caption line.
4. **Real materials and soft shadows** — layered `--shadow-soft`, 26–28px radii, a 1px light top edge on dark cards.
5. **One idea per screen**; full-row targets; pill buttons; dots for progress.
6. **Dark mode follows the nine rules** (docs/dark-mode-rules.md): tinted black (`#0a0f18`), closer things lighter (`#121a28` cards), dimmed nav, softened accent, ~90% white text (`#e6e9f0`), thinner dark headings, a thin light top edge, colour from the content.
7. **Onboarding** (docs/onboarding-playbook.md): ask what's wrong before scanning, every answer gets a payoff preview from the latest scan, ask for the folder late, "You're all set", then one page per core value before the dashboard.
8. **Unslop parts 1–5**: no coloured left borders, delete extra text, never nest modals, plain copy, badges only for exceptions, no layout shift, full-row targets, one skeleton, one anchor, palette from the product, filters in the URL, no separator characters, don't squeeze text, controls next to what they change, skip the greeting, group related things, change the default font/icons, show logos.

### Tokens (all four pages)
`--bg #f4f6f9 / #0a0f18` · `--surface #ffffff / #121a28` · `--surface-2 #e9edf4 / #1a2436` · `--ink #0c1220 / #e6e9f0` · `--muted #5a6577 / #9aa6ba` · `--accent #2f6bff / #8fb0ff` · `--accent-on #ffffff / #0a0f18` · light tints `#2f6bff #5a8bff #7fa6ff #a3c0ff #c7d9ff` · dark tints `#2e5cd8 #2b55c4 #2546a2 #1f3880 #182a60`.

