# Round 38 research notes (2026-12-19)

## Inspicado
- https://inspicado.com/ was opened in OpenBot Browser at 2026-12-19T03:02:26.678Z (tab a56cde87-b020-4b16-9ee8-cecd9bf48ccd). It returned HTTP 503 and the notice `temporarily offline because of heavy bot traffic`. No Inspicado product screens or flows were available, and none are claimed. This is the same access limit recorded in rounds 31-37.

## Broad discovery and official references inspected
- A broad web search for Windows disk analyzers and cleaners was used for discovery only. It surfaced TreeSize, WinDirStat, BleachBit, WizTree/DiskAnalyzer and adjacent cleanup apps; no search-result claim is treated as a verified product fact.
- https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html was opened and read in OpenBot Browser (tab 592ec4d4-e730-4554-bfbd-43504e5e6091). The page states: `Color is not the only way of distinguishing information` and `Use information in addition to color, such as shape or text, to convey meaning.` Adapted principle: the result heading, icon shape and amount label must all agree, rather than relying on a green panel alone.
- https://docs.bleachbit.org/doc/general-usage/ was opened and read in OpenBot Browser (tab 8e31f66d-04ee-46eb-a3d6-009d09f8a3ab). The readable instructions say to click Preview, review the list of files, adjust and preview again, then click Delete; Preview is described as safe and making no changes. A consent dialog was present, so no complete authenticated or interactive competitor flow is claimed.
- Prior rounds' official competitor references remain background, including TreeSize, WinDirStat, Duplicate Cleaner, Microsoft storage guidance and Wise Disk Cleaner. No executable was downloaded or run, and no branding, assets or wording was copied. Coverage is not exhaustive.

## Candidate checked and rejected
- The cleanup-run `errors` array is validated by `static/app.js` but is not rendered as a separate receipt section. Inspection of `cleaner.py` `_recycle_files` showed that each adapter exception is appended to both `result.failures` and `result.errors`; `api_server.py` serializes both. Rendering both would duplicate the same failure, so this was not changed.

## Selected issue and idea adapted
- Real browser reproduction against the saved pre-fix page showed that a zero result titled `Nothing was removed` and a partial result titled `Cleanup finished with failures` both retained the static green check, green gradient and `Space Freed` label from app.html.
- Idea sentence: `This cleanup result feels like a truthful receipt because the words, symbol and amount panel describe the same outcome, so the person can tell success, exceptions and no-change results apart at a glance.`
- The fix keeps the existing result journey and receipt data. It derives one visual tone from the existing outcome facts, changes the SVG shape and amount label, and applies scoped panel treatments. Success keeps its green check and gradient, darkened from the old `#22c55e`/`#059669` pair to `#15803d`/`#065f46` after the old pair measured only 2.28:1 and 3.77:1 against white. The new pair measures 5.02:1 and 7.68:1. The icon is decorative and hidden from assistive technology because the heading and receipt already carry the meaning.
- Final browser captures cover zero with a skip, failure, success in light and dark themes, zero-byte movement, positive skips and an empty neutral result. Desktop and phone screenshots were opened and inspected. Phone checks at 375 px reported 360 px document width, reduced motion enabled and focus on the result heading. Structured values and the contrast spot check are in `browser-final.json`.
