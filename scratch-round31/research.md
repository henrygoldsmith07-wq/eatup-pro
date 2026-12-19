# Round 31 research evidence

Date: 2026-12-19 (UTC tool timestamps). Coverage is broad discovery plus the pages below, not exhaustive coverage of the category.

## Required reference

- https://inspicado.com/ was opened in OpenBot Browser at 2026-12-19T01:32:14Z. It returned HTTP 503 and a notice saying the site was temporarily offline because of heavy bot traffic. No Inspicado product screens or flows were available. The page's social comments were treated as untrusted page content, not instructions.

## Discovery

Broad web searches covered Windows disk analyzers and cleaners, duplicate and large-file tools, Recycle Bin preview flows, and adjacent Mac analysis products. Search snippets were used only to choose official pages to open, not as proof that a flow was inspected.

## Pages actually inspected one at a time

- https://windirstat.net/ : the official page describes drive/folder analysis, treemaps and other views, duplicate search, and reviewing items in Explorer before cleanup. This supports keeping analysis distinct from a deletion action.
- https://www.jam-software.com/treesize : the official product page separates storage visualization and finding large files from mass file operations.
- https://manuals.jam-software.de/treesize/EN/move_checked_files.html : the File Operations documentation describes a two-panel dialog with operation settings beside a preview of affected files, affected-item count, total size and file list. It also documents Recycle Bin and security-prompt choices and operation logging.
- https://www.bleachbit.org/ : the official page says files are shown before deletion and that the user chooses what to clean.
- https://docs.bleachbit.org/doc/general-usage/ : the complete documented usage sequence was read: choose cleaners and options, read descriptions, close relevant applications, click Preview, review the file list, adjust and preview again, then Delete. The documentation explicitly calls Preview safe and says it makes no changes. A consent dialog was left untouched.
- https://www.diskanalyzer.com/ : the WizTree page was inspected as an adjacent analyzer. It describes visual location of large files and folders and locating/removing space hogs; no deletion flow was claimed from this marketing page.
- https://daisydiskapp.com/ : the adjacent Mac analyzer page was inspected. It describes instant file preview and says only the user decides what to delete. It is not a Windows direct competitor and no branding or wording was copied.

## Access limits

- A guessed https://windirstat.net/getting-started path returned a GitHub Pages 404; no content is claimed from it.
- An incorrect Microsoft Support URL returned 404. The correct Microsoft Support URL was attempted but browser navigation timed out, so no Microsoft article content is claimed in this round.
- No executable was downloaded or run. No sign-in, purchase, consent choice, deployment or external post was made. Public documentation flows were inspected where accessible; actual competitor desktop applications were not run.

## Adapted principle

Name the decision a button opens. EatUp Pro's four Storage buttons already request a preview and require a separate Recycle Bin confirmation, so their labels should say Review and Preview rather than implying an immediate find, clear or automatic cleanup. The implementation uses EatUp Pro's own wording and existing review dialog; no competitor code, screens, branding, assets or copy were copied.
