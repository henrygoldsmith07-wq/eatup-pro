# Round 33 research — 2026-12-19

## Required reference

- https://inspicado.com/ was opened in OpenBot Browser at 2026-12-19T01:52:39.648Z. The page returned HTTP 503 and said it was `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available; the outage page and its messages were not treated as product evidence.

## Discovery

Broad web searches covered direct disk cleaners, duplicate finders, disk-space analyzers, exclusion lists, empty results, and accessible names. Search snippets were used for discovery only, not as inspected evidence. The pages below were then opened one at a time in OpenBot Browser. No executable was downloaded or run, no account was used, and coverage is not exhaustive.

## Pages actually inspected

- https://manuals.jam-software.de/treesize_free/EN/scan.html — folder selection, Stop Scan retaining data gathered so far, filtering, and the optional Hide empty folders setting. This confirms that empty results and stopping are explicit product states, not placeholders to invent.
- https://docs.bleachbit.org/doc/general-usage/ — cleaner descriptions, option selection, safe Preview, review of the file list, adjustment, and Delete. The existing EatUp Pro review boundary remains unchanged.
- https://github.com/windirstat/windirstat/wiki/Reading-Results — linked result views for understanding the largest files and folders before acting on them.
- https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows — checking space left, reviewing files before deletion, and the Recycle Bin note. A guessed shorter Microsoft URL, https://support.microsoft.com/en-us/windows/free-up-drive-space-in-windows, returned 404 and supplied no evidence.
- https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/ — programmatically provided accessible names, including the aria-label and aria-labelledby naming techniques, and the need to test the names presented to assistive technology.
- https://www.w3.org/WAI/ARIA/apg/patterns/button/ — native button behavior for actions, including deletion, and keyboard interaction. The fix keeps a native button and adds only a specific accessible name.
- https://lists.wisecleaner.com/how-to/437-how-to-exclude-specific-items-in-wise-disk-cleaner.html — exclusions prevent specific files or folders from scanning and cleaning; the exclusion list can be reviewed and items deleted when needs change, after which they can be included again. This makes the identity of each removal action safety-relevant.
- https://support.microsoft.com/en-us/windows/add-an-exclusion-to-windows-security-811816c0-4dfd-af4a-47e4-c301afe13b26 — redirected to the Windows Security virus-and-threat-protection page; its exclusion guidance says excluding a file or folder is safer than turning off real-time protection.
- https://www.digitalvolcano.co.uk/duplicatecleanermanual/file_removal_tab.htm — operations apply to previously marked files, with marked count and size, progress, results, and logging.
- https://www.digitalvolcano.co.uk/duplicatecleanermanual/delete_files.htm — Recycle Bin behavior, problem-file handling, and protection for important system folders. These are existing safety behaviors, not new claims made for EatUp Pro.

The Duplicate Cleaner pages were read from their successful snapshots. A generic script wait for the word `Exclusion` timed out on those two pages because that word was not present; it was not a page-access failure and no content is claimed from the wait. W3C font-cache messages did not prevent the text from being read.

## Adapted principle

A protected-path removal is a safety-relevant action on a named item. Each native Unprotect button therefore exposes `Unprotect <exact path>` as its accessible name while retaining its visible label and existing request payload. After a successful keyboard removal, focus stays at the same list position, or moves to the path input when no rows remain. A failed request leaves focus and typed input alone. No branding, assets, wording, confirmation flow, or executable behavior was copied.
