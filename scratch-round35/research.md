# Round 35 research (2026-12-19)

## Inspicado (required consult)

- https://inspicado.com opened in OpenBot Browser at ~02:25 UTC on 2026-12-19.
- Result: still the outage page, "inspicado is temporarily offline because of heavy bot traffic... we'll be back", with its public testimonial wall. No product screens or flows were available, and none are claimed. Same access limit as rounds 32, 33 and 34.

## Competitor and adjacent apps

- Direct competitor and adjacent-app flows for the scan-to-review journey were inspected live in rounds 32 and 33 (WinDirStat, TreeSize, BleachBit, DiskAnalyzer, DiscReveal, DaisyDisk; links in scratch-round32/research.md and scratch-round33/research.md). This round adapted no new competitor pattern; coverage is not exhaustive and no branding, assets or wording was copied.
- The design reference used this round is the repository's own established pattern: the `#scanStatus { overflow-wrap: anywhere; }` rule in static/app.css ("Long drive and folder names wrap inside the scan dialog instead of forcing a horizontal scrollbar on phone screens") and the inline `style="overflow-wrap:anywhere"` on `#cleanupResultDetails` in app.html. `overflow-wrap` is an inherited CSS property, which is why the post-run result details were already protected while the pre-confirmation review dialog was not.

## Candidate evaluation (skill step 6 loop subsection)

- Investigated: the round-13 parked long-token overflow. The original cleanup-card count-span instance is no longer reachable because round-16 scan validation rejects non-numeric count/size fields before that renderer.
- Reproduced genuinely: the same token class still reaches the pre-confirmation review dialog through `cleanup_preview` intended_actions/skips/adapter_failures, which validation accepts as any non-empty string. A realistic 125-character deep path (no spaces) clipped mid-token at 375 px with a sideways scrollbar inside the dialog (phone-before.png, browser-final.json).
- Accepted: one-line wrap fix in `reviewSection` plus a 17-check focused suite.
- Rejected: expanding to other components. The protected-paths list and the files list already use `truncate` with `min-w-0`; `#scanStatus` already wraps; the result-details section already inherits `overflow-wrap: anywhere`.
