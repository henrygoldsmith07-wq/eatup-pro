# Round 45 browser evidence

All product fixtures were controlled in-memory responses on the real local `app.html`, `static/app.js`, and edited `static/app.css`, served at `127.0.0.1:4880`. No backend, disk scan, user file, Recycle Bin operation, or deletion ran. Reduced-motion emulation was on. Final measurements used a fresh navigation and the final external stylesheet.

## Valid before measurements

The first baseline attempt caught theme/dialog transitions and a zero-width bar, so those readings were discarded. The valid fresh-reload run used condition waits for the expected track color, open dialog, visible idle bar, and indeterminate animation. Running-width samples from that baseline were not used because its width transition had not settled; its color readings were valid.

| Theme | Track | Original static fill ratio | Original indeterminate stop ratios |
|---|---|---:|---|
| Light | `rgb(229, 229, 229)` | 2.919685:1 | 2.919685 / 1.431522 / 2.919685:1 |
| Dark | `rgb(64, 64, 64)` | 2.819102:1 | 2.819102 / 5.749749 / 2.819102:1 |

The original fill was `rgb(59, 130, 246)` (`#3b82f6`). The original gradient was `linear-gradient(90deg, rgb(59, 130, 246), rgb(147, 197, 253), rgb(59, 130, 246))`. The typed target was `D:/Projects` throughout. Structured values are in `browser-before.json`.

## Final measurements

| Theme | Track | Final static fill | Static ratio | Final indeterminate stop ratios |
|---|---|---|---:|---|
| Light | `rgb(229, 229, 229)` | `rgb(37, 99, 235)` | 4.103035:1 | 4.103035 / 5.320050 / 4.103035:1 |
| Dark | `rgb(64, 64, 64)` | `rgb(96, 165, 250)` | 4.078149:1 | 4.078149 / 5.749749 / 4.078149:1 |

The final light gradient was `linear-gradient(90deg, rgb(37, 99, 235), rgb(29, 78, 216), rgb(37, 99, 235))`. The final dark gradient was `linear-gradient(90deg, rgb(96, 165, 250), rgb(147, 197, 253), rgb(96, 165, 250))`. The existing `scan-indeterminate` animation remained present. After an explicit settled wait, the scan fill was 153.59375px wide inside a 384px track, exactly 40%. Document client/scroll width was 1265/1265px in both themes. Structured values are in `browser-after.json`.

One measurement call was rejected because its timeout exceeded the browser tool's 30-second limit. The already-completed reload and fixture setup were not repeated; the measurement was rerun with a valid timeout. This was a driver error, not a product failure.

## Width sweep

The ordinary nine-category fixture retained nine progress bars and `D:/Projects` at every width:

| Viewport | Document client / scroll width | Fill | Track |
|---|---:|---|---|
| 320px | 305 / 305px | `rgb(37, 99, 235)` | `rgb(229, 229, 229)` |
| 375px | 360 / 360px | `rgb(37, 99, 235)` | `rgb(229, 229, 229)` |
| 768px | 753 / 753px | `rgb(37, 99, 235)` | `rgb(229, 229, 229)` |
| 1280px | 1265 / 1265px | `rgb(37, 99, 235)` | `rgb(229, 229, 229)` |

Structured values are in `widths.json`.

## Other states checked at 375px

- **Empty:** `No category data in this scan. The selected location may be empty.` rendered with zero map tiles, 360/360px document width, and the target preserved.
- **Loading:** the real scan dialog was open with the final indeterminate gradient. Focus was on `cancelScanButton`; its computed outline was `rgb(229, 151, 0) auto 1px`. The target and 360/360px width were preserved.
- **Error:** the controlled dialog had `role="alertdialog"`, `aria-labelledby="apiErrorTitle"`, and focus on Dismiss. The target and width were preserved.
- **Success:** the controlled result renderer produced `Cleanup Complete!`, `1.0 GB`, success tone, and focus on `resultsTitle`. This called only the renderer and did not execute cleanup or move a file. The target and width were preserved.

Structured values are in `browser-states.json`.

## Images inspected

- `phone-after-light.png` and `phone-after-dark.png`: the actual storage results and category progress bars at 375px, with no sideways overflow.
- `phone-loading-light.png`: the scan dialog, final blue indeterminate fill, preserved `D:/Projects`, and visible Stop scan focus outline.
- `desktop-after-light.png` and `desktop-after-dark.png`: the storage map, category bars, and Free Up Space panel at 1280px in both themes.

The first phone capture showed only the quick-action cards and was not counted as evidence of the changed region. The final captures were scrolled to `#storageResults` and opened as images after the theme transition settled. This was a targeted progress and state check, not a full-page contrast, screen-reader, real-device, older-browser, no-script, motion-feel, or performance audit. The static-only server returned the expected 404 for `/api/v1/exclusions`; this was not a live-backend pass.
