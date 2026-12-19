# Round 37 research notes (2026-12-19)

## Inspicado
- https://inspicado.com/ opened in OpenBot Browser at 2026-12-19T02:50Z (tab 9c5dc7b6-8178-475d-a9af-b7a3261a2685). Returned the same "temporarily offline because of heavy bot traffic" notice as rounds 31-36 (page title "we'll be back · inspicado"). No Inspicado product screens or flows were available. Access limit recorded; coverage not exhaustive.

## Official references inspected this round
- https://github.com/windirstat/windirstat/wiki/Reading-Results (inspected 2026-12-19T02:51Z): WinDirStat presents one scan through several linked views; list columns pair each item with its own name and size. Adapted principle: a visualization row must describe the item it actually names, so labels and symbols key off the item's identity (its name), not its position in a list.
- Prior rounds' official references remain valid background: TreeSize manual (manuals.jam-software.de), BleachBit docs (docs.bleachbit.org), Microsoft storage support pages, W3C ARIA APG, Duplicate Cleaner manual (digitalvolcano.co.uk).

## Primary evidence (repo's own contract)
- cleaner.py line 40: CATEGORIES = ('Applications', 'Videos', 'Documents', 'Images', 'Music', 'Downloads', 'System', 'Temporary', 'Other') — nine categories including Temporary.
- cleaner.py line 168: categories = {name: 0 for name in CATEGORIES}; line 621 serializes all nine in that order.
- static/app.js (pre-fix) renderCategoryBars: const icons = [8 entries, no Temporary]; icon = icons[index % icons.length] — positional. With the live nine-category payload, Temporary (index 7) inherited Other's box and Other (index 8) wrapped to the Applications disc. Any reordered or subset payload mispairs further icons.
- static/app.js prepareCleanupCategories already uses icon '🗑️' for its 'Temporary Files' row, so the wastebasket is this app's existing symbol for temporary files.

## Idea adapted
Name-keyed symbol assignment with an explicit fallback: each category name maps to its own icon; unknown names fall back to the Other box (catch-all meaning). Temporary reuses the wastebasket already used on the cleanup screen so one concept keeps one symbol across screens.

No executable was downloaded or run. No branding, assets or wording was copied.
