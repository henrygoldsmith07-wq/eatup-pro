# Round 44 product research

Date: 2026-12-19 (Europe/London run clock; research approximately 04:30-04:32 UTC).

## Required reference

- https://inspicado.com/ was reopened in OpenBot Browser after `list_tabs` and returned HTTP 503 at 2026-12-19T04:30:42Z. The page said it was temporarily offline because of heavy bot traffic. No Inspicado product screens or flows were available, so none are claimed as inspected.

## Discovery searches

Three broad web searches covered: (1) Windows disk cleanup and disk-space analyzers with treemaps and category breakdowns, (2) disk-cleanup storage headers, large numbers, mobile reflow and accessibility, and (3) official WCAG 2.2 reflow guidance. They surfaced WinDirStat, TreeSize, WizTree, BleachBit, Wise Disk Cleaner, Microsoft Storage and W3C. Search-result claims were used for discovery only, not as proof of behavior or accessibility.

## Official material inspected one at a time

1. **TreeSize, product page**  
   https://www.jam-software.com/treesize  
   The page describes Explorer-like navigation, pie, bar and treemap charts, detailed folder breakdowns, and large-file finding. Useful idea: keep a compact visualization connected to readable details rather than forcing every value into a small tile.

2. **TreeSize, Visual Tour**  
   https://www.jam-software.com/treesize/screens.shtml  
   The linked tour was followed from the product page. Its text and image alternative text describe the main window, details view, treemap, bar chart, pie chart, file extensions, users, file age, top files, configuration, report comparison and task scheduling. The treemap section describes hierarchical subfolder tiles. This was a static tour, not an executable product flow; no screenshot or branding was copied.

3. **WinDirStat, Reading Results**  
   https://github.com/windirstat/windirstat/wiki/Reading-Results  
   The page describes linked result views, largest files and folders, sortable size columns, proportion bars, percentages and treemap layouts. Useful idea: preserve the detailed name and amount alongside the visualization. Some GitHub asset requests failed while the text remained available.

4. **WizTree**  
   https://diskanalyzer.com/  
   The official page describes a visual treemap for locating files and folders using the most space. This supports retaining EatUp Pro's existing map while making its companion summary readable. No executable was downloaded or run.

5. **Microsoft, Free up drive space in Windows**  
   https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows  
   The page describes checking available drive space and reviewing cleanup recommendations and categories before cleaning. Useful idea: keep the amount and its meaning visible together, and reflow them when space is limited. Some console or telemetry warnings occurred; no sign-in or settings change was attempted.

6. **BleachBit, General usage**  
   https://docs.bleachbit.org/doc/general-usage/  
   The documentation says Preview is safe and makes no changes, then asks the reader to review the file list, adjust options and preview again before Delete. This supports leaving EatUp Pro's existing review and confirmation journey unchanged.

7. **Wise Disk Cleaner**  
   https://www.wisecleaner.com/wise-disk-cleaner.html  
   The adjacent cleanup page was inspected for category and cleanup patterns. Its marketing claims were not independently verified and no accessibility or responsive claim is adopted from it. No interactive flow was inspected.

8. **W3C, Understanding SC 1.4.10 Reflow**  
   https://www.w3.org/WAI/WCAG22/Understanding/reflow.html  
   The guidance calls for content to reflow at a width equivalent to 320 CSS pixels without loss of information or two-dimensional scrolling, except for content that genuinely requires a two-dimensional layout. This is the direct accessibility basis for the scoped storage-header fix. Some font requests failed; the guidance text remained readable.

## Adapted idea and limits

The adapted idea is deliberately narrow: let the existing storage summary wrap, allow long drive names and totals to shrink and wrap, retain right alignment, and keep every value in the DOM. No scan data, tile geometry, category rows, cleanup review, API payload, deletion behavior, branding, assets or wording was copied or changed.

Coverage is not exhaustive. No complete competitor interactive flow was accessible or claimed, no real device or screen reader was used, and no external service was written to. Raw page summaries are preserved in `research-raw.json` in this directory.
