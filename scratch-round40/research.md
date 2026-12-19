# Round 40 research notes (2026-12-19)

## Inspicado
- https://inspicado.com/ was reloaded in OpenBot Browser at 2026-12-19T03:28:54Z (tab a4cf11f1-3f55-4764-9e46-e721c21ef893). It returned HTTP 503 and the notice `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, and none are claimed. This is the same access limit recorded in rounds 31-39.

## Broad discovery and official references inspected
- A broad web search for Windows disk cleanup apps, preview and review flows, protected paths, receipts and accessibility was used for discovery only. It surfaced BleachBit, WinDirStat, TreeSize, CCleaner and Wise Disk Cleaner plus adjacent guidance. Search-result claims are not treated as verified product facts.
- https://docs.bleachbit.org/doc/general-usage/ was read in OpenBot Browser (tab 949d93de-c919-431c-9bb0-ede90c6f8261). The instructions say to click Preview, review the files, adjust and preview again, then click Delete; Preview is safe and makes no changes. A consent notice was present, so no complete interactive competitor flow is claimed.
- https://github.com/windirstat/windirstat/wiki/Reading-Results was read in OpenBot Browser (tab 9c5dc7b6-8178-475d-a9af-b7a3261a2685). The first navigation script timed out; a fresh read of the loaded page then succeeded. The page describes extension-linked colors, hover path and size readouts, labels where they fit, and appearance presets including High Contrast. Adapted principle: visual styling never substitutes for readable text and a clear selected item. No executable was downloaded or run.
- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html was read in OpenBot Browser (tab 89178a28-f774-4efe-b9db-d5e08887f703). It states a 4.5:1 minimum for normal text and 3:1 for large-scale text. Adapted principle: measure the actual opacity-composited text color against every relevant gradient stop and panel color, without rounding a near miss.
- https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html was also opened and read while checking a keyboard-focus candidate. That candidate was rejected because `static/app.css` already contains the treemap focus indicator and focus-label rules from an earlier round.
- Prior rounds' official TreeSize, Duplicate Cleaner, Wise Disk Cleaner and Microsoft storage references remain background. Coverage is not exhaustive; no branding, assets or wording was copied.

## Candidates checked
- Rejected: another treemap keyboard-label fix. The existing `.treemap-item:focus-visible` and `.treemap-item:focus-visible .treemap-label` rules already implement it, so repeating it would duplicate earlier work.
- Accepted: cleanup-result secondary text. The real page computed `opacity: 0.9` for `resultsAmountLabel` and `freedMessage`. White at that opacity measured 4.385:1 at the success gradient start and 4.382:1 on warning panels, below the normal-text minimum. Failure and neutral panels passed even before the change.

## Selected issue and idea adapted
- Idea sentence: `This cleanup receipt feels like a clear workshop ticket because the outcome label and next-step message stay readable on every result color, so the person can trust what happened and what to do next.`
- The swap check is behavioral: replacing EatUp Pro with another cleaner's name would not make a 4.382:1 line readable, so the fix is measurable opacity in the existing receipt, not a new visual direction.
- The smallest complete change is one scoped CSS rule plus a focused regression test. Existing wording, outcome tones, icon shapes, amounts, receipt data, focus behavior and cleanup behavior stay unchanged.
