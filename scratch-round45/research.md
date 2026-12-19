# Round 45 product research

Date: 2026-12-19 (Europe/London run clock; research approximately 04:44-04:47 UTC).

## Required reference

- https://inspicado.com/ was reopened in OpenBot Browser at 2026-12-19T04:44:30Z. It returned HTTP 503 and the text `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, so none are claimed as inspected.

## Discovery searches

Three broad web searches covered: (1) Windows disk-space analyzers with treemaps and category breakdowns, (2) WCAG 2.2 contrast and target-size guidance, and (3) cleanup products with preview and review before deletion. They surfaced TreeSize, WinDirStat, WizTree, BleachBit, Microsoft Storage Sense and W3C. Search-result claims were used for discovery only, not as proof of behavior or accessibility. In particular, marketing speed and customer claims were not adopted.

## Official material inspected one at a time

1. **TreeSize, Visual Tour**  
   https://www.jam-software.com/treesize/screens.shtml  
   The live page describes the main window, details view, hierarchical treemap, bar and pie charts, file extensions, users, file age, top files, configuration, report comparison and task scheduling. Useful idea: keep a visualization connected to readable details rather than making a small graphic carry all the information. This was a static product tour, not an executable competitor flow.

2. **WinDirStat, Reading Results**  
   https://github.com/windirstat/windirstat/wiki/Reading-Results  
   The live page describes linked result views, largest files and folders, sortable size columns, size proportions, percentages and physical versus logical size. Useful idea: preserve a readable amount and its meaning alongside the visualization. No executable was downloaded or run.

3. **WizTree, official product page**  
   https://diskanalyzer.com/  
   The live page describes a visual treemap for locating files and folders using the most space. This supports retaining EatUp Pro's existing map and making its companion progress indicators perceivable. No interactive flow or download was used.

4. **BleachBit, General usage**  
   https://docs.bleachbit.org/doc/general-usage/  
   The documentation says Preview is safe and makes no changes, then asks the reader to review the file list, adjust options and preview again before Delete. This supports leaving EatUp Pro's review and confirmation journey unchanged. A consent dialog was present; no consent or settings change was made and no complete interactive flow is claimed.

5. **Microsoft, Free up drive space in Windows**  
   https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows  
   The live support page was opened and its storage guidance text inspected. It describes checking available drive space and working through cleanup steps. No sign-in, settings change or interactive cleanup was attempted.

6. **W3C, Understanding SC 1.4.3 Contrast (Minimum)**  
   https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html  
   The live guidance states 4.5:1 for normal text and 3:1 for large-scale text, with exceptions. This round's change concerns meaningful graphical fills, so the non-text criterion below is the direct basis.

7. **W3C, Understanding SC 1.4.11 Non-text Contrast**  
   https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html  
   The live guidance requires visual information needed to identify user-interface components and meaningful graphics to have at least 3:1 contrast against adjacent colors, without rounding near misses. The measured progress-fill issue is evaluated against this rule.

8. **W3C, Understanding SC 2.5.8 Target Size (Minimum)**  
   https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html  
   The live guidance states a 24 by 24 CSS pixel minimum, with spacing, equivalent, inline, user-agent and essential exceptions. The small treemap tiles and checkboxes were recorded as separate parked work; no target geometry was changed in this round.

## Adapted idea and limits

The adapted idea is deliberately narrow: keep the existing blue progress language, but use a darker blue fill on the light neutral track and a lighter blue fill on the dark neutral track. Apply the same measurable treatment to the scan's indeterminate gradient, without changing its animation, width, labels, scan data, cleanup review or deletion behavior. No branding, assets, wording or competitor code was copied.

Coverage is not exhaustive. No complete competitor interactive flow was accessible or claimed, no real device or screen reader was used, and no external service was written to. The local product measurements and before/after evidence are recorded separately in `browser-evidence.md` and the round's JSON/logs.
