# Round 43 product research

Date: 2026-12-19 (Europe/London run clock; research approximately 04:08-04:10 UTC).

## Required reference

- https://inspicado.com/ was opened in OpenBot Browser in a fresh tab and returned HTTP 503. The page said it was temporarily offline because of heavy bot traffic. No Inspicado product screens or flows were available, so none are claimed as inspected.

## Discovery searches

Two broad web searches covered direct and adjacent products: disk cleanup / disk-space analyzers with treemaps and category breakdowns, and Windows cleanup category lists with reflow and accessibility. They surfaced WinDirStat, TreeSize, WizTree, BleachBit, Wise Disk Cleaner, Microsoft Storage Sense and Cleanup recommendations, and W3C guidance. Search-result claims were used for discovery only, not as proof of behavior or accessibility.

## Official material inspected one at a time

1. **WinDirStat, Reading Results**  
   https://github.com/windirstat/windirstat/wiki/Reading-Results  
   The page describes linked views, largest files and folders, sortable size columns, proportion bars, percentages, and several treemap layouts. Useful idea: keep the detailed name and size available beside or below a compact visualization rather than forcing all text into a small tile. No interactive executable flow was inspected.

2. **TreeSize**  
   https://www.jam-software.com/treesize  
   The official page describes Explorer-like navigation, pie, bar and treemap charts, detailed folder breakdowns, and large-file finding. Useful idea: a storage overview should lead to readable details, not hide the category name or amount. Some font requests reported `ERR_CACHE_MISS`; the product text remained readable. No complete interactive flow was inspected.

3. **WizTree**  
   https://diskanalyzer.com/  
   The official page describes a visual treemap for locating files and folders using the most space. This supports keeping the existing map while making its companion category list readable. No executable was downloaded or run and no interactive flow is claimed.

4. **BleachBit, General usage**  
   https://docs.bleachbit.org/doc/general-usage/  
   The documentation says Preview is safe and makes no changes, then asks the person to review the file list, adjust options and preview again before Delete. This supports leaving EatUp Pro's existing review and confirmation journey unchanged. One font request failed; the documentation text remained readable.

5. **Wise Disk Cleaner**  
   https://www.wisecleaner.com/wise-disk-cleaner.html  
   The page was inspected for adjacent cleanup patterns. Its own wording mentions interface scaling and light/dark modes; that wording was not independently verified and no accessibility or responsive claim is adopted from it. One font request failed. No interactive flow was inspected.

6. **Microsoft, Free up drive space in Windows**  
   https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows  
   The Cleanup recommendations section tells the reader to review categories, select items, see the amount of space saved, and then choose Clean up. Useful idea: keep each category name and its amount visible together when space allows, and reflow them when it does not. Some font and telemetry requests reported errors; no sign-in or settings change was attempted.

7. **W3C, Understanding SC 1.4.10 Reflow**  
   https://www.w3.org/WAI/WCAG22/Understanding/reflow.html  
   The guidance calls for content to reflow at a width equivalent to 320 CSS pixels without loss of information or two-dimensional scrolling, except for content that genuinely requires a two-dimensional layout. This is the direct accessibility basis for the scoped category-row fix. Some font requests failed; the guidance text remained readable.

## Adapted idea and limits

The adapted idea is deliberately narrow: let the existing Category Distribution heading wrap, allow long unbroken category names and values to shrink and wrap, and keep the complete text in the DOM. No scan data, tile geometry, cleanup review, API payload, deletion behavior, branding, assets or wording was copied or changed.

Coverage is not exhaustive. No complete competitor interactive flow was accessible or claimed, no real device or screen reader was used, and no external service was written to. Raw page summaries are preserved in `research-raw-round43.json` in the agent work area; the evidence needed for this round is summarized here and in the append-only audit.
