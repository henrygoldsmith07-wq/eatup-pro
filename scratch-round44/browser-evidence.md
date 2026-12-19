# Round 44 browser evidence

All fixtures were controlled in-memory scan responses on the real local `app.html`, `static/app.js`, and edited `static/app.css`, served at `127.0.0.1:4880`. No backend, disk scan, user file, Recycle Bin operation, or deletion ran. Reduced-motion emulation was on. A fresh navigation loaded the final external stylesheet; `prototypePresent` was false in every final measurement.

## Reproduced baseline

At a 320px viewport with `total_used_gb` and `total_space_gb` set to `123456789` and short category names:

- Document `scrollWidth` was 314px against a 305px `clientWidth` (the viewport was 320px including the vertical scrollbar).
- The offenders were the existing `.text-right` storage-total container, `#totalUsed`, and its `p.text-sm` total line.
- The complete values were present in the DOM but extended to approximately 313.8px, outside the 305px content area.
- `phone-before-top.png` and `phone-before-header.png` were opened and inspected. The latter shows the clipped total at the right edge and a horizontal scrollbar.

## Actual edited stylesheet

The final CSS was measured after a fresh navigation, not with the browser-only prototype.

| Viewport | Fixture | Document client / scroll width | Offenders | Input |
|---|---|---:|---:|---|
| 320px | Ordinary totals | 305 / 305px | 0 | `D:/Projects` preserved |
| 320px | Extreme totals | 305 / 305px | 0 | `D:/Projects` preserved |
| 320px | Long unbroken drive name | 305 / 305px | 0 | `D:/Projects` preserved |
| 320px | Empty scan | 305 / 305px | 0 | `D:/Projects` preserved |
| 375px | All four fixtures | 360 / 360px | 0 | `D:/Projects` preserved |
| 768px | All four fixtures | 753 / 753px | 0 | `D:/Projects` preserved |
| 1280px | All four fixtures | 1265 / 1265px | 0 | `D:/Projects` preserved |

The extreme total remained exactly `123456789.0 GB used` and `of 123456789.0 GB total`; the long heading remained exactly `Usage for ` plus the complete fixture drive. Computed `flex-wrap` was `wrap` and `overflow-wrap` was `anywhere` on the heading and totals. Very long synthetic drive names can make the header vertically tall; no text was truncated or removed. Category client/scroll widths also remained equal in every final fixture.

## Other states checked

- Empty categories rendered `No category data in this scan. The selected location may be empty.` with zero map tiles and no overflow.
- A controlled loading dialog was open with the indeterminate progress class; focus was on `cancelScanButton` and the typed target remained `D:/Projects`.
- A controlled error dialog had `role="alertdialog"`, `aria-labelledby="apiErrorTitle"`, and focus on `Dismiss`; the target remained `D:/Projects`.
- A controlled success fixture rendered `Cleanup Complete!` and `1.0 GB`. This called only the real result renderer with fixture data; it did not execute cleanup or move a file.
- The target remained `D:/Projects` after all state checks. No live API failure or destructive success was claimed.

## Images inspected

- `phone-before-top.png` and `phone-before-header.png`: baseline page and clipped header/horizontal scrollbar.
- `phone-after-light.png` and `phone-after-dark.png`: final extreme-total header at 320px, with complete wrapping text and no horizontal scrollbar.
- `desktop-after-light.png` and `desktop-after-dark.png`: final ordinary header at 1280px, retaining the existing desktop composition.

The final images were opened and visually inspected after the theme transition settled. This was a targeted reflow and state check, not a full-page contrast, screen-reader, real-device, older-browser, no-script, motion, or performance audit.
