# Round 41 research notes (2026-12-19)

## Inspicado
- https://inspicado.com/ was reloaded in OpenBot Browser at 2026-12-19T03:41:07Z (tab a4cf11f1-3f55-4764-9e46-e721c21ef893). It returned HTTP 503 and the notice `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, and none are claimed.

## Broad discovery
- A broad web search for Windows disk cleanup apps, preview and review flows, protected folders, accessibility and contrast was used for discovery only. It surfaced BleachBit, WinDirStat, TreeSize, Wise Disk Cleaner, CCleaner and adjacent Microsoft guidance. Search-result claims are not treated as verified product facts.

## Official pages actually inspected one at a time
- https://docs.bleachbit.org/doc/general-usage/ was read in OpenBot Browser. The instructions say to select cleaners, click Preview, review the file list, adjust and preview again, then click Delete. Preview is described as safe and making no changes. A consent dialog was present, so no complete interactive competitor flow is claimed.
- https://github.com/windirstat/windirstat/wiki/Reading-Results was read in OpenBot Browser. The page describes starting with the largest files and folders, size columns, size proportions and several treemap layouts. Adapted principle: a visualization still needs readable sizes and a clear route to the underlying item.
- https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows was read in OpenBot Browser. It describes Storage Sense and Cleanup recommendations for reviewing and freeing storage. No interactive Microsoft flow was run.
- https://www.jam-software.com/treesize_free redirected to https://www.jam-software.com/treesize and was read in OpenBot Browser. The official page describes detailed disk-space analysis and duplicate and large-file finding. No executable was downloaded or run.
- https://www.wisecleaner.com/wise-disk-cleaner.html was read in OpenBot Browser. The official page describes a Windows utility for freeing disk space, removing system junk and clearing privacy traces. Its text loaded, although several font requests reported `ERR_CACHE_MISS`; no visual-fidelity or interactive-flow claim is made.
- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html was read in OpenBot Browser. It states 4.5:1 for normal text and 3:1 for large-scale text, and says threshold values must not be rounded.
- https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html was read in OpenBot Browser. It states a 3:1 minimum for visual information needed to identify user-interface components and states. Its text loaded despite font-request errors.

Coverage is not exhaustive. No complete interactive competitor flow is claimed, no executable was downloaded or run, and no branding, assets or wording was copied. Raw captured page summaries are in `research-raw.json`.

## Candidates checked
- Accepted: large-file size text in the cleanup preview. The real renderer uses 16px, 700-weight `text-brand-500`; the compiled color is #3b82f6. On the actual light #fafafa file panel it measured 3.523686:1, below the 4.5:1 normal-text minimum. The original dark #171717 panel measured 4.874476:1 and already passed.
- Deferred: treemap label contrast and layout. In the controlled eight-category fixture, white hover/focus labels measured from 2.278609:1 to 4.466894:1 across the current tile colors, and the indigo always-visible size line measured 4.392320:1 at 0.9 opacity. Several small tiles were only about 14px tall, so a readable fix needs a label-layout decision as well as color. Positional tile colors were already parked for the owner; this round does not change them.

## Selected issue and idea adapted
- Idea sentence: `This cleanup preview feels like a clearly labeled workshop ticket because each large-file size stays readable against its own panel, so the person can judge the space before review.`
- The swap check is behavioral: replacing EatUp Pro with another cleaner's name would not make a 3.524:1 size readable. The fix is measurable contrast in the existing file row, not a new visual direction.
- The smallest complete change is two scoped CSS color rules plus a focused regression test. File paths, amounts, selection, review tokens, cleanup behavior, wording and control states stay unchanged.
