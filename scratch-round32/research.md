# Round 32 research — 2026-12-19

## Required reference

- https://inspicado.com/ was opened in OpenBot Browser at 2026-12-19T01:44:33Z. It returned HTTP 503 and the notice `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available. The first attempt included an optional Chrome parameter and was rejected because no Chrome tabs are shared in this turn; the successful read used the default OpenBot browser tab.

## Discovery

Broad web searches covered direct disk cleaners and adjacent disk-space analyzers: WinDirStat, TreeSize, BleachBit, WizTree, DiscReveal and DaisyDisk. Search results were used for discovery only. The pages below were then opened one at a time in OpenBot Browser. No executable was downloaded or run, no account was used, and coverage is not exhaustive.

## Pages actually inspected

- https://windirstat.net/ — disk usage views, largest files, duplicate search, and the instruction to review items in Explorer before cleanup.
- https://github.com/windirstat/windirstat/wiki/Getting-Started — first scan, linked results views, and the warning to review path, type, size and location before cleaning.
- https://github.com/windirstat/windirstat/wiki/Cleaning-Up — safe cleanup workflow, confirmation prompts, Recycle Bin behavior, and explicit warnings about Windows, application and profile folders.
- https://www.jam-software.com/treesize — storage visualization, large-file and duplicate finding, and mass operations.
- https://manuals.jam-software.de/treesize/EN/move_checked_files.html — File Operations dialog with affected-item count, total size, preview list, security prompt and optional Recycle Bin move.
- https://docs.bleachbit.org/doc/general-usage/ — cleaner descriptions, option selection, safe Preview, review and adjustment before Delete.
- https://www.diskanalyzer.com/ — WizTree visual treemap and locating large files and folders.
- https://discreveal.com/ — live results, user-controlled cleanup, confirmation and extra warnings for sensitive folders.
- https://discreveal.com/guides/what-is-taking-up-disk-space/ — complete guide flow from scan to largest folders to review before removal; states that a large folder is not automatically disposable and that Windows/application folders may be needed.
- https://daisydiskapp.com/ — adjacent Mac analyzer; says only the user decides what to delete and system files are safeguarded.

## Adapted principle

Storage analysis and cleanup eligibility are different facts. A category tile may describe size without claiming that the category is safe or available to clean. The improvement will keep EatUp Pro's existing category name and size, remove the universal cleanup claim, and point to the established Cleanup review rather than adding a new deletion path. No branding, assets or wording were copied.
