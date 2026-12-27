# UI unslop audit — 2026-12-24

Audited every interface file in the repo (`index.html`, `features.html`, `app.html`, `analytics_dashboard.html`, `static/app.js`, `static/index.js`, `static/features.js`, `static/analytics_dashboard.js`, `static/app.css`, `static/index.css`, `static/features.css`, `static/analytics_dashboard.css`) against Henry's 10 UI unslop rules (`DESIGN_RULES.md`). Baseline: `main` at `9687275`. Fixes: branch `fix/ui-unslop-rules`.

## Rule 1 — No colored left borders

| Before | After |
| --- | --- |
| `analytics_dashboard.html:41,53,65,77` — four metric cards with `border-l-4 border-blue-500` / `green` / `purple` / `orange` | Removed the left bars; neutral cards with neutral icon circles (`bg-gray-50 dark:bg-gray-700`) |

## Rule 2 — Delete extra text

| Before | After |
| --- | --- |
| `app.html:66` "Analyze your disk usage and free up space" under Storage Overview | Deleted |
| `app.html:74,79,84,89` quick-action helper lines ("Preview temporary files first" …) repeating the headings | Deleted; headings stay |
| `app.html:92` "Every quick action opens a review. Nothing moves to the Recycle Bin until you confirm." | "Nothing moves to the Recycle Bin until you confirm." |
| `app.html:108` two-sentence category hint with keyboard instructions | "Select a category to see its storage details." |
| `app.html:121` "Scan your drive to see how much space temporary files and duplicates are using." (card only renders after a scan) | Deleted; "Cleanable estimate: --." stays |
| `app.html:132` "Review and remove unwanted files safely" | Deleted |
| `app.html:150` "Estimate only. The review step lists exactly what would be removed before anything is deleted." | "The review lists every file before anything is removed." |
| `app.html:163` "Protecting a folder covers everything inside it." | Deleted |
| `app.html:241` API key dialog helper | "Stored for this tab only. Leave blank to clear." |
| `static/app.js:343` per-card helper "Moved to Recycle Bin after confirmation" / "Not included in the current scan" | Deleted |
| `static/app.js:285` long category details message | `${category} files: ${size}. Review files on the Cleanup screen before removing anything.` |
| `static/app.js:1695,1697` "Skipped: changed since scan or ambiguous" / "Adapter failures" | "Skipped" / "Could not be moved" |
| `static/app.js:1089-1152` dead legacy `populateStorageData` and `renderCleanupCategories` | Deleted |
| `static/analytics_dashboard.js:76-81` dead `showDataError` | Deleted |
| `index.html:98` marketing hero paragraph | Plain one-liner: "Find what's using space on your Windows drive, review the files, and move them to the Recycle Bin." |
| `index.html:194` features subtitle | Deleted |
| `index.html:217` "Never manually search again." | Deleted |
| `index.html:271-276` "Ready to Upgrade?" gradient card | Deleted |
| `index.html:287` pricing disclaimer + two fake tiers | One honest card: "Free and open source — MIT licence. No paid tier, no licence keys, no checkout." |
| `index.html:395` FAQ subtitle | Deleted |
| `index.html:476-479` "No orders to look up" card | Deleted |
| `features.html:39` "Visualize your entire disk usage with our beautiful treemap interface" | "Every folder on the drive, sized by how much space it uses." |
| `features.html:136-149` Safety First paragraph + three bullets | One paragraph: "Every file you remove goes to the Recycle Bin first. Protected paths are skipped in previews and cleanups." |
| `analytics_dashboard.html` "Refresh Data", "Recent Cleanup Activities", "Storage Usage Trend (90 Days)", "Category Distribution", "Drive Full Prediction", "AI Recommendations" | "Refresh", "Cleanup history", "Storage used (90 days)", "Categories", "Drive full estimate", "Recommendations" |
| `static/analytics_dashboard.js:253` priority label on every recommendation | Deleted |

## Rule 3 — Never nest modals

| Before | After |
| --- | --- |
| `static/app.js:910,928` a Stop-scan error `role="alertdialog"` was appended inside the open `scanModal` dialog (dialog inside dialog), plus `static/app.js:670-689` handoff code | Removed. A failed Stop writes the inline status line ("Stop request failed. Try again or wait for the scan to finish.") and re-enables Stop; `apiUnavailable` always appends one page-level dialog |
| `static/analytics_dashboard.js:39` `window.prompt()` for the API key | Native `<dialog id="apiKeyDialog">` in `analytics_dashboard.html`, same pattern as `app.html` |

## Rule 4 — Write plain copy

| Before | After |
| --- | --- |
| `app.html:184-192` "Cleanup Complete!" / "Successfully freed up space on your drive" / "Your disk has more breathing room now!" | "Cleanup complete"; clean success leaves intro and message empty (the amount panel and receipt carry the facts); skip message is "Review the skipped files below." |
| `static/app.js:1467-1469` same copy | Same fix |
| `static/app.js:1426,1691` "file(s)", "adapter failure(s)" | Proper pluralization (`1 file` / `2 files`) and "failed" |
| `index.html:193` "Everything you need to take control" | "What it does" |
| `index.html:236-268` "Pro Features Included" with features that do not exist (real-time monitoring, automated schedules, priority support) | "Also included" with real features only: REST API and CLI, analytics dashboard, protected paths, scan history |
| `index.html:286-385` "Simple pricing. No subscription" + fake $5.99 Pro tier | "Free and open source" single card |
| `index.html:424` "Yes! EatUp only removes…" | "EatUp only removes…" |
| `index.html:462` "How do I upgrade to Pro?" | "Is there a paid version?" |
| `index.html:47,76,103,328` "Download" / "Download Now" / "Launch EatUp Pro" / "Download Free" for a link to the web app; secondary "View Features" pointed at `app.html` | "Open app" everywhere; secondary "See features" links to `#features` |
| `features.html:151` "Launch EatUp Free" | "Open app" |
| `features.html:127-154` gradient "Safety First" card with "No permanent data loss risk" | Neutral "Recycle Bin first" card with accurate copy |

## Rule 5 — Critique it, then delete more

Deleted after the first pass: dead renderers in `app.js` and `analytics_dashboard.js`; the scan-cancel handoff block; `index.html` "Ready to Upgrade?" card, "No orders to look up" card, fake pricing tiers, floating "15 GB Cleanup Ready" stat, "47% Used" pill, hero gradient blobs, gradient logo/text, scroll-reveal classes and JS; `features.html` emoji icon boxes and hover-only treemap labels; `analytics_dashboard.html` emoji nav buttons.

## Rule 6 — Badges only for exceptions

| Before | After |
| --- | --- |
| `index.html:120-122` "47% Used" pill | Removed; the progress bar and "47%" text carry it |
| `index.html:334` "Popular" badge on the Pro tier | Removed with the fake tier |
| `static/analytics_dashboard.js:208` status pill on every cleanup row | "Completed" is plain text; only "Partial" keeps a badge |
| `static/analytics_dashboard.js:253` priority label on every recommendation | Removed |

## Rule 7 — No layout shift

| Before | After |
| --- | --- |
| `analytics_dashboard.html:45,57,69,81` "-- GB" text replaced by values | Skeleton spans with the final size; values replace them |
| `analytics_dashboard.html:95,101` canvases with no reserved height, replaced by shorter notes | `.chart-box h-64` fixed height; `.chart-empty` fills the box |
| `analytics_dashboard.html:131-137` "Calculating..." icon block replaced by result | `#predictionCard` min-height 140px + skeleton |
| `analytics_dashboard.html:119` empty tbody until fetch | Three skeleton rows |
| `analytics_dashboard.html:144` empty recommendations list until fetch | Two skeleton rows |
| `static/analytics_dashboard.js:86` button text "Refresh Data" → "Refreshing…" changed width | Label stays "Refresh"; disabled + `aria-busy` while loading |
| `static/app.js:1878` exclusions list empty while loading | Three `.skeleton-row` rows matching the 2.75rem row height |
| `static/app.css:49` scan status line could wrap and resize the dialog | `#scanStatus` min-height 2.5rem |
| `index.html` / `features.html` `.reveal` content invisible until scroll JS ran | Reveal classes and JS removed; content visible immediately; preconnect added to features/analytics font links |

## Rule 8 — Make the full row clickable

| Before | After |
| --- | --- |
| `static/app.js:261` small "Details" button repeated on every category row | Whole row is `role="button"`, `tabindex="0"`, click + Enter/Space, 44px min height, hover and focus-visible styles; button removed |
| Quick actions, FAQ rows, cleanup category cards, treemap tiles | Already full-target; unchanged |
| Protected-path rows | Keep an explicit "Unprotect" button: destructive single action, not a navigation row |

## Rule 9 — Study real apps

- `index.html`: solid brand logo and buttons, neutral hero (no gradient blobs, gradient text or floating animation), one accent colour, plain cards.
- `app.html`: emoji removed from quick actions and the API key nav button (SVG key icon); cleanup cards use plain headings.
- `analytics_dashboard.html`: emoji nav buttons replaced with SVG key and theme icons; neutral metric icon circles; `scope="col"` on table headers.
- `features.html`: one `h1` ("Storage map") and `h2` sections; treemap labels always visible instead of hover-only; non-interactive tiles no longer in the tab order.
- Kept: category-bar emoji in `app.js` (name→icon mapping is covered by `tests/ui_app_category_icons_test.js`).

## Rule 10 — Use one skeleton

One `.skeleton` rule (same neutral fill, 0.5rem radius, 1.4s pulse, reduced-motion respected) in `static/app.css` and `static/analytics_dashboard.css`, with size modifiers (`.skeleton-value`, `.skeleton-chart`, `.skeleton-cell`, `.skeleton-line`, `.skeleton-prediction`, `.skeleton-row`). Used for the exclusions list and every analytics loading state.

## Verification

- `node --test tests/*_test.js` — 56/56 pass (copy assertions updated where the copy changed on purpose; new assertions cover the plain success copy and the single-layer Stop error).
- `python -m pytest tests -q` — see the PR checks; one pre-existing Linux-only whitelist failure (`tests/test_whitelist.py::test_whitelist_normalizes_and_survives_a_new_store`) is unrelated and reproduces on unmodified `main`.
