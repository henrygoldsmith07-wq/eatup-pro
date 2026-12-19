# Round 36 research notes

## Inspicado
- https://inspicado.com/ opened at 2026-12-19T02:36:00Z. Returned the same "temporarily offline because of heavy bot traffic" page as rounds 31-35. No product screens or flows available.

## Official references inspected (one at a time)
- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html (already open from round 34; WCAG 2.2 target size minimum)
- https://manuals.jam-software.de/treesize/EN/move_checked_files.html (affected-item preview, count, total size - TreeSize shows explicit zero/empty states rather than blank panels)
- https://docs.bleachbit.org/doc/general-usage/ (safe Preview shows "no files" explicitly rather than an empty list)
- https://github.com/windirstat/windirstat/wiki/Reading-Results (linked result views; empty results are stated, not left blank)

## Adapted principle
A zero result is a real answer, not a missing one. Competitor tools state "no data" or "0 bytes" explicitly. A blank panel or a "--" placeholder reads as broken or still loading. The fix renders validated zeros honestly and names the empty state in plain words.

## Access limits
- Inspicado remained offline (HTTP 503 heavy-bot-traffic page).
- No executable was downloaded or run.
- Coverage is not exhaustive; no branding, assets, or wording was copied.
