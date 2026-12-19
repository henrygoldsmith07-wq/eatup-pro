# Round 43 browser evidence

All fixtures were controlled in-memory scan responses on the real local `app.html`, `static/app.js`, and edited `static/app.css`, served at `127.0.0.1:4880`. No backend, disk scan, user file, Recycle Bin operation, or deletion ran. Reduced-motion emulation was on. The prototype stylesheet was removed by a fresh navigation before the final measurements; `prototypePresent` was false.

## Reproduced baseline

At a 375px viewport with `ExtraordinarilyLongCategoryName` in the controlled categories:

- Document and body width: 396px.
- Category list: 264px client width versus 348px scroll width.
- The long name ended at approximately 350px and its value ended at approximately 396px, outside the 375px viewport.
- The saved image `phone-before.png` shows the clipped value and horizontal scrollbar.

## Actual edited stylesheet

| Viewport | Document width | Category client / scroll width | Result |
|---|---:|---:|---|
| 320px | 305px | 209 / 209px | Long name and value inside viewport |
| 375px | 360px | 264 / 264px | Long name wraps; value remains visible |
| 768px | 753px | 293 / 293px | No sideways overflow |
| 1280px | 1265px | 549 / 549px | Existing one-line rows retained where they fit |

At 375px the long name occupied two lines and its `27.6% (24.00 GB)` value moved below it. The complete name and value remained in the DOM, with `overflow-wrap: anywhere` computed on both. The typed target remained `D:/Projects`.

A separate synthetic 300-character unbroken category name, with ordinary totals, also passed:

- 320px: document 305px, category client/scroll 209/209px, all 300 characters preserved, no elements outside the 305px document client width.
- 375px: document 360px, category client/scroll 264/264px, all 300 characters preserved and the name and value inside the viewport.

## Other states checked

- Nine ordinary categories rendered in light and dark themes at 375px: 9 rows, document 360px, category client/scroll 264/264px.
- Empty categories rendered the explicit `No category data in this scan. The selected location may be empty.` message, zero map tiles, and no overflow.
- A controlled scan-loading dialog was open with the indeterminate progress class and preserved `D:/Projects`.
- A controlled error dialog was present with accessible name reference `apiErrorTitle`, no overflow, and preserved `D:/Projects`.
- The target remained `D:/Projects` after all state checks.

## Separate parked finding

An additional synthetic fixture used an extremely large total (`123456789` GB). With a short category name, and with both the large total and 300-character name, the document was 314px against a 305px client width at a 320px viewport. The offenders were the existing `.text-right` storage-header total and its two text lines, not `#categoryBars`. The long-name-only fixture had no offenders. This is recorded as a separate header reflow issue; it was not changed in this round.

## Images inspected

- `phone-before.png`: baseline overflow.
- `phone-prototype.png`: browser-only prototype, not counted as the final implementation.
- `phone-after-light.png` and `phone-after-dark.png`: final edited CSS at 375px.
- `desktop-after-light.png` and `desktop-after-dark.png`: final edited CSS at 1280px.

The final images were opened and visually inspected. They show the complete long category name and percentage in both themes and no horizontal scrollbar. This was a targeted reflow check, not a full-page contrast, screen-reader, real-device, older-browser, or performance audit.
