# Round 42 research notes (2026-12-19)

## Required product reference
- https://inspicado.com/ was reloaded in OpenBot Browser at 2026-12-19T03:53:07Z (tab a4cf11f1-3f55-4764-9e46-e721c21ef893). It returned HTTP 503 and said it was `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, and none are claimed.

## Broad discovery
- Two broad web searches covered Windows disk cleaners and disk-space analyzers, duplicate and large-file finding, treemaps, label readability, and accessibility. They surfaced BleachBit, WinDirStat, TreeSize, WizTree, Wise Disk Cleaner, and Microsoft guidance. Search-result claims were used for discovery only.
- One search answer made unsupported accessibility claims about TreeSize and linked non-official pages. Those claims were rejected; no WCAG, screen-reader, or certification claim is taken from that answer.

## Official pages actually inspected one at a time
- https://github.com/windirstat/windirstat/wiki/Reading-Results was reloaded in OpenBot Browser. It describes linked file, size, and visualization views; hovering a shape shows path and size; `View > Show Extensions` adds labels where they fit; folder names appear where there is enough room; and appearance presets include High Contrast. Adapted principle: suppress labels that do not fit and keep the full item information in linked views rather than clipping it.
- https://www.jam-software.com/treesize was reloaded in OpenBot Browser. The official page describes Explorer-like navigation, pie/bar/treemap charts, detailed folder breakdowns, and large-file finding. Adapted principle: the visualization needs a readable detailed view beside it. One third-party tracker request failed; the product text remained readable and no visual-fidelity claim is made.
- https://diskanalyzer.com/ was opened in OpenBot Browser (WizTree tab f5b68914-6629-4e9a-8935-3bcf5d9e0021). The official page describes a visual treemap for locating large files and folders. No executable was downloaded or run and no interactive flow is claimed.
- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html was reloaded in OpenBot Browser. It states 4.5:1 for normal text, 3:1 for large-scale text, and exceptions only for incidental text, logotypes, and similar cases. The treemap category and size labels are meaningful normal-sized text, so the 4.5:1 threshold applies.

Coverage is not exhaustive. No complete interactive competitor flow is claimed, no executable was downloaded or run, and no branding, assets, or wording was copied.

## Local evidence and candidates
- Baseline: all 28 existing UI/CSS suites passed with 1,138 UI checks and 181 CSS class rules, 1,319 combined. `py -m pytest --version` reported `No module named pytest`; `package.json` is absent, so npm checks are unavailable.
- Real-page controlled fixture before the change: white hover/focus labels measured 2.278609:1 to 4.466894:1 across the current tile colors. The always-visible size line uses 0.9 opacity; its indigo measurement was 4.392320:1. Six tiles were about 14.22px tall while their label content needed 17px. The fixed 192px map held nine implicit grid rows and had 195px scroll height.
- Accepted candidate: scoped treemap text and focus treatment. Use fully opaque black text on the unchanged saturated tile colors, prevent the parent hover fade from reducing contrast, swap size text for the category label on hover/focus, use a dark focus outline, and suppress text only on tiles at most 119px wide or 23px tall. Full category and size remain in the tile title, accessible name, activation details, and category list.
- Deferred candidate: changing tile colors, proportions, grid spans, or minimum touch-target sizing. Those are owner product/layout decisions and are not needed for this text-fit and contrast correction.
- Separate parked issue: a synthetic `ExtraordinarilyLongCategoryName` caused the existing Category Distribution row to overflow at phone width. The treemap label itself stayed inside its tile with ellipsis; the category-list percentage row caused document width 396px at a 375px viewport. This round does not claim to fix that separate list-layout issue.

## Design skill route and idea
- Route: repeated scheduled small fix plus loop tier. Read steps 1, 3, and 7; step 4 Floor; step 6 Build core, Measurable finish rules, and the existing loop subsection; step 15 Always and Loop tiers; and the Appendix D loop row. Swarm, SEO, paywall, new brand, new signature move, and new feature-card sections are skipped because this is one scoped accessibility correction to an existing screen.
- Real intent: a Windows user reviewing scan results must be able to tell which category each tile represents and how much space it uses before deciding whether to open cleanup.
- Idea sentence: `This storage map feels like a labeled workshop plan because each category name and size appears only where it fits and stays readable on its tile, so the person can find the next category without straining.`
- Closest default look: the existing utility dashboard. The accidental default was white or inherited text at reduced opacity directly on bright tile colors, plus labels inside tiles too small to contain them. The deliberate replacement is measured dark text, no parent fade, a dark focus ring, and fit-based label suppression; tile colors and cleanup behavior stay unchanged.
- Swap check: another cleaner's name would not make a 2.278609:1 label readable or fit 17px of text into a 14px tile. The improvement is measurable readability in this storage-review routine, not a new visual direction. No blind brand test is needed because no brand was made.
- Browser prototypes are in `prototype-desktop-refined.json` and `prototype-phone.json`; the executable browser prototype source is `prototype-run.js`. These are pre-edit prototypes, not final verification.
