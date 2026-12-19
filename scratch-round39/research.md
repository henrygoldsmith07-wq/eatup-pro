# Round 39 research notes (2026-12-19)

## Inspicado
- https://inspicado.com/ was reloaded in OpenBot Browser at 2026-12-19T03:17:17Z (tab a4cf11f1-3f55-4764-9e46-e721c21ef893). It returned HTTP 503 and the notice `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, and none are claimed. This is the same access limit recorded in rounds 31-38.

## Broad discovery and official references inspected
- A broad web search for Windows disk cleanup apps was used for discovery only. It surfaced BleachBit, WinDirStat and CCleaner, plus adjacent cleanup guidance. Search-result claims are not treated as verified product facts.
- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html was opened and read in OpenBot Browser (tab 89178a28-f774-4efe-b9db-d5e08887f703). The page states a 4.5:1 minimum for normal text and 3:1 for large-scale text. It also says the values are thresholds and must not be rounded: 4.499:1 does not meet 4.5:1. Adapted principle: measure the actual default, hover, gradient and opacity states rather than rounding a near miss.
- https://docs.bleachbit.org/doc/general-usage/ was opened and read in OpenBot Browser (tab 949d93de-c919-431c-9bb0-ede90c6f8261). The readable instructions say to click Preview, review the files, adjust and preview again, then click Delete; Preview is safe and makes no changes. No complete interactive competitor flow is claimed.
- https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/free-up-drive-space-in-windows was opened and read in OpenBot Browser (tab a1b5aadd-24f6-41ed-bc22-9b8c2229180e). The page describes Storage Sense and Cleanup recommendations, reviewing categories and showing the amount of space that would be saved. No interactive Microsoft flow was run.
- Prior rounds' official competitor references remain background, including WinDirStat, TreeSize, Duplicate Cleaner and Wise Disk Cleaner. No executable was downloaded or run, and no branding, assets or wording was copied. Coverage is not exhaustive.

## Candidates checked
- Accepted: primary-action contrast across the scan, review and confirmation journey. Real browser measurements found normal-text failures in the smart-cleanup gradient (3.68:1 at its start), Free Up Space gradient (2.28:1 and 3.77:1), Start Cleanup text (3.30:1), Start scan and Protect path (3.68:1), light-mode space estimate (2.28:1), Send to Recycle Bin (2.28:1), and Move to Recycle Bin (3.76:1).
- Rejected for this round: positional treemap tile colors remain a separate consistency decision; dead-code removal still needs owner approval; partial multi-category receipts still need Henry's decision. None was expanded into this CSS-only fix.

## Selected issue and idea adapted
- Idea sentence: `This cleanup flow feels like a clearly labeled workshop bench because the blue scan, green review and red confirmation actions stay readable at their actual sizes, so the person can see the next safe step without straining.`
- The swap check is behavioral: replacing EatUp Pro with another cleaner's name would not make a 2.28:1 button readable, so the fix is measurable contrast in the existing controls, not a new visual direction.
- The fix preserves the established blue, green and red meanings and all behavior. It uses #2563eb/#1d4ed8 for brand buttons, #2563eb/#1e40af for the smart-card gradient, #15803d/#065f46 for the green panel, #15803d/#166534 for the review button, and #dc2626/#b91c1c for confirmation. The light estimate uses #15803d and the dark estimate #4ade80.
- The smart-card description must use full opacity: white at 0.9 opacity over #2563eb measured 4.49:1, which W3C says does not pass. Full opacity measures 5.17:1.
- Final browser captures cover desktop and phone storage, cleanup, review and success states in light mode, plus a dark-mode estimate measurement. Structured values are in `browser-final.json` and `contrast-candidates.log`.
