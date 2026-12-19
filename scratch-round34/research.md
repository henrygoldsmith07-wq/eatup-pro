# Round 34 research — 2026-12-19

## Required reference

- https://inspicado.com/ was opened in OpenBot Browser at the start of this run (tab a8d8641d-cccf-4738-a8e6-6973788f1d68). The page title was `we’ll be back · inspicado` and the text said inspicado is `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available; the outage page was not treated as product evidence. This is the third consecutive round with the same access limit (rounds 32 and 33 recorded it too).

## Official documentation inspected live

- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html — opened and read in OpenBot Browser this run. WCAG 2.2 SC 2.5.8 Target Size (Minimum), Level AA: pointer targets should be at least 24 by 24 CSS pixels, with a spacing exception for undersized targets. Used as the external benchmark for the pre-fix 22 px button height. A web search of the same official page confirmed the spacing-exception wording before the browser visit.

## Prior competitor research reused, not re-inspected

- Rounds 32 and 33 inspected, one page at a time: the TreeSize Free manual, BleachBit documentation, the WinDirStat wiki, Microsoft support pages, the W3C ARIA APG name and button patterns, the Wise Disk Cleaner exclusions guide, and the Duplicate Cleaner manual. Direct links are recorded in `scratch-round32/research.md` and `scratch-round33/research.md`.
- This round’s change is an internal stylesheet-consistency fix on the same Protected paths journey, so no new competitor pattern was adapted. No branding, assets, wording, or code was copied from any product. Coverage is not exhaustive and no exhaustive claim is made.

## Adapted principle

- Restore the exact value the design already specified (the Tailwind `py-1` utility equals .25rem vertical padding) instead of inventing a new size, and add a regression guard (`tests/css_utility_coverage_test.js`) so a stale compiled stylesheet cannot silently strip a referenced class again.
