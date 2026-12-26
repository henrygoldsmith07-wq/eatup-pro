# EatUp Pro - Disk Cleanup Tool 🚀

A modern, powerful disk space analyzer and cleanup tool for Windows. Analyze your storage, find duplicates, remove temporary files, and reclaim valuable space safely.

**Current API version**: 1.2.0 (reported by `/api/v1/health`), with **real duplicate detection** and a **suggestion engine wired into the API**. The repository also contains experimental `v8.x` research modules; they are not connected to the web UI or the documented REST API.

## 🌟 Features

### Core Functionality
- **Real Storage Analysis** - Live scan of disk usage by category with actual file system traversal
- **Duplicate Detection** - MD5-based content hashing finds identical files across the system
- **Temporary File Cleaner** - Safely clean system temp files with Recycle Bin protection
- **Large File Finder** - Identify files consuming massive space (configurable threshold)
- **Smart Cleanup** - Automated intelligent cleanup recommendations based on safety scoring
- **Safe Deletion** - All files moved to Recycle Bin first (restorable for 14+ days)
- **Exclusion List** - Protect specific files or folders so cleanup never touches them

### User Experience
- Modern dark/light theme support
- Interactive file browsing interface with real-time data
- Real-time progress indicators during scans and cleanup
- Detailed scan reports with JSON export
- Cross-platform compatible (Windows 10/11)
- REST API for integration with external tools
- Desktop app wrapper (Electron) and mobile companion (React Native)

## 🆕 Version 1.1.0 Improvements

### Major Enhancements
- **Real Duplicate Detection**: MD5-based content hashing finds identical files across your system, replacing placeholder mock data
- **Production Deployment Configured**: Complete Vercel deployment setup with `vercel.json`, environment variables, and comprehensive deployment guide
- **Enhanced AI Safety Scoring**: Improved feature extraction and recommendation engine with configurable weights
- **Better Performance**: Optimized scanning with chunked hash computation and smart depth limiting

### Technical Improvements
- Fixed import errors in core modules
- Added proper error handling throughout duplicate detection
- Enhanced logging for troubleshooting
- Production-ready configuration files

## 📦 Installation

### Prerequisites
- Python 3.8 or higher
- Windows 10 or Windows 11

### Setup Instructions

1. **Clone or download this repository**

2. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

3. **Run the application**:
   ```bash
   # Command-line version
   python cleaner.py
   
   # Or start the API server, then open http://localhost:5000/app.html
   python api_server.py
   ```

## 🎯 Usage Guide

### Quick Start

#### Method 1: Web Interface (Recommended)
1. Run `python api_server.py` - it serves both the UI and the API on `127.0.0.1:5000`
2. Open http://localhost:5000/app.html
3. Follow the on-screen instructions

The scan dialog accepts a drive letter or folder path and shows the server's
real phase and file count while scanning. The progress bar is indeterminate
until the scan completes, because the total file count is not known in advance.
"Stop scan" (or Escape) sends `POST /api/v1/scan/cancel/<scan_id>`; a cancelled
scan records no results and changes no files.

The browser's cleanup buttons now run a real `POST /api/v1/cleanup/preview` first.
The review dialog lists each intended file, every skip with its reason, and
adapter failures; nothing is sent to the Recycle Bin until "Move to Recycle Bin"
is pressed. Quick actions and "Start Cleanup" go through the same review step.

That confirmation is bound to the preview: the server returns a `preview_id`
and only deletes the exact paths shown in the dialog. If a new scan changes the
candidate set, the review expires (15 minutes), or the id is reused, cleanup is
refused with `No files were changed` and the user is asked to review again.
Files that appear after the review are skipped with the reason `not_in_preview`.
The CLI and older clients that omit `preview_id` keep the previous behaviour.

Opening `app.html` directly from disk (or from the Vercel deployment) cannot reach the API and shows an error; it does not show sample figures.

The server only listens on localhost by default. Set `API_KEY` to require an `X-API-Key` header on
destructive endpoints, `HOST` to change the bind address, and `CORS_ORIGINS` (comma-separated) if a UI
on another origin needs access. On Vercel (`VERCEL=1`), the loopback host guard is skipped and
`API_KEY` is required for every `/api/v1/*` endpoint except `/api/v1/health`; without `API_KEY`
those endpoints return `403`.

#### Method 2: Command Line
```bash
python cleaner.py            # scans C: by default
python cleaner.py D:\         # scans a specific drive or folder
```

Then select from the menu:
- **1** - Scan Drive (Initial analysis)
- **2** - Find Duplicates
- **3** - Cleanup Temp Files (Safest)
- **4** - Cleanup Large Files (>1GB)
- **5** - Smart Cleanup (All recommended items)
- **6** - Export Report (JSON format)
- **7** - Exit
- **8** - Save Session
- **9** - Reload Session
- **10** - Protect Path (add to the exclusion list)
- **11** - Unprotect Path
- **12** - List Protected Paths

The last scan is saved to `data/scan_session.json` after every scan, duplicate
search and completed cleanup, and restored automatically at startup. Set
`EATUP_SESSION_PATH` to store it elsewhere. Writes are atomic: if a save fails,
the previous session is left intact, a warning is shown, and the current
results stay usable in memory until the next successful save. The REST API
uses the same session file, so `/api/v1/scan/latest` and the scan-id results
endpoint survive a server restart. Exported reports use the scan's recorded
completion time and include its id, rather than stamping export time.

A saved duplicate preview is revalidated when it is reopened: if a candidate
was modified, replaced at the same path, or its keeper changed or disappeared,
that group is skipped with a reason instead of being recycled. Before asking
for confirmation the CLI lists each intended action and every skip with its
reason, so the review step can be judged item by item. The exported report
records `intended_actions`, `skips` and `adapter_failures` separately.
For testing, `EATUP_RECYCLE_LOG` replaces deletion with a recording-only
adapter that appends each intended action as JSONL and never touches a file;
`EATUP_RECYCLE_FAIL_CONTAINS` makes that adapter fail for matching paths.

**Exclusion list.** Paths added with menu option 10 are never passed to the
Recycle Bin adapter: they are skipped in previews and in real cleanups, exactly
as a whitelist behaves in comparable cleaners. A protected folder covers all of
its descendants; matching is case-insensitive on Windows. The list is stored
at `data/whitelist.json` (override with `EATUP_WHITELIST_PATH`), survives a
restart, and appears as `excluded` skips in the exported report. Every entry
point - CLI, REST API and scheduler - honours it. Note that protected bytes
still appear in the reported cleanable size; only the action is suppressed.
If the list exists but cannot be read or parsed, cleanup fails closed: preview
and cleanup are refused with an error and no file is touched. A missing file is
treated as an empty list, which lets a fresh install start normally.

Protected paths can also be managed from the web app: the **Protected paths**
panel on the Cleanup screen lists them and lets you add or remove entries. The
same store is exposed by the REST API (`GET /api/v1/exclusions`,
`POST /api/v1/exclusions/add`, `POST /api/v1/exclusions/remove`), so a path
protected in the UI is skipped by the CLI, API and scheduler alike. All three
endpoints fail closed with `409` when the exclusion list is unreadable.

### Understanding Results

After scanning, you'll see:
- **Total Storage Used** - How much space is occupied
- **Category Breakdown** - Apps, Videos, Documents, Images, Music, Downloads, System, Other
- **Cleanable Space** - Amount of space that can be safely freed
- **File Counts** - Number of files in each cleanup category

### Safety Features

✅ **Recycle Bin Protection** - All deletions go to Recycle Bin  
✅ **Dry Run Mode** - Preview what will be deleted before committing  
✅ **No Permanent Loss** - Restore any deleted file from Recycle Bin  
✅ **System File Protection** - Skips critical system files automatically  

## ⚠️ Current Limitations

- Cloud storage connect endpoints (`/api/v1/cloud/connect/*`) return HTTP 501: `cloud_storage.py` is a CLI demo, not a working OAuth integration. The docs in `ADVANCED_FEATURES.md` and `FEATURES_SUMMARY.md` describe an intended design, not shipped behavior.
- AI analysis (`/api/v1/ai/analyze`) uses a simple weighted heuristic in `ai_suggestions.py`, not a trained model. It advises; it never deletes on its own.
- The API server is a local tool. Set `API_KEY` before binding to a non-loopback `HOST`; without a key, destructive endpoints reject non-local callers. On Vercel (`VERCEL=1`), `API_KEY` is required for every `/api/v1/*` endpoint except `/api/v1/health`.

## 🗂️ File Categories

The tool analyzes and categorizes files into:

| Category | Description | Safe to Clean? |
|----------|-------------|----------------|
| Temporary | Files in `AppData\Local\Temp`, `Windows\Temp`, `C:\Temp`, plus `.tmp`/`.temp`/`.crdownload`/`.part`/`~$*` files older than a day | ✅ Yes |
| Downloads | ISO files, installers | ⚠️ Review first |
| Duplicates | Identical files | ✅ Yes |
| Large Files | >1GB files | ⚠️ Verify importance |
| Applications | Installed programs | ❌ No |
| Videos | Media files | ⚠️ Personal choice |
| Documents | Your files | ❌ No |
| System | Windows files | ❌ No |

## 📊 Reports

Export detailed scans as JSON:
```python
cleaner.export_report()  # Creates timestamped report file
```

Report includes:
- Timestamp and drive info
- Category breakdown (in GB)
- File counts for cleanup categories
- System statistics (CPU, Memory usage)
- Total cleanable space

## 🔧 Customization

### Modify Scan Settings

Edit `cleaner.py`:

```python
# Adjust max directory depth for faster scanning
max_depth = 5

# Change large file threshold (in GB)
min_size_gb = 1

# Adjust category thresholds
categories = {
    'Videos': 0,
    'Documents': 0,
    # ... customize as needed
}
```

### Color Scheme

Customize in Tailwind config within HTML files:

```javascript
colors: { 
    brand: { 
        500: '#0071e3',  // Main brand color
        600: '#0077ed',  // Hover state
        700: '#005bb5'   // Active state
    }
}
```

## 🐛 Troubleshooting

### "Permission denied" errors
- Run Python as Administrator
- Some files may be in use by other processes

### Slow scanning
- Default limit: 5 levels deep (adjust `max_depth`)
- Limit results per category (e.g., top 100 files)

### Dependencies missing
```bash
pip install -r requirements.txt
```

### Can't delete certain files
- Close applications using those files
- Check file permissions
- Restart computer and try again

## 🛠️ Advanced Features

### Programmatic Usage

```python
from cleaner import EatUpCleaner

# Create cleaner instance
cleaner = EatUpCleaner()

# Scan drive
result = cleaner.scan_drive("C:")

# Get specific file types
temp_files = cleaner.get_temp_files_list(limit=50)

# Duplicates are only cleaned after they have been found
cleaner.find_duplicates()

# Perform cleanup (dry run first!)
preview = cleaner.smart_cleanup(dry_run=True)

print(f"Will free: {preview.freed_bytes / (1024**3):.2f} GB from {preview.files_deleted} files")

# Actually execute
result = cleaner.smart_cleanup(dry_run=False)
print(result.errors)  # Files that could not be moved to the Recycle Bin
```

### Adding New Categories

Add the name to `CATEGORIES` in `cleaner.py` and extend `_classify_file()`:

```python
@staticmethod
def _classify_file(filepath: Path) -> str:
    # Add new extension groups
    if filepath.suffix.lower() in {'.myformat', '.another'}:
        return 'MyCustomCategory'
    
    # ... existing code
```

## 🎨 Rebuilding the stylesheet

The site uses a precompiled `static/tailwind.css` (no runtime CDN script), which keeps the strict Content-Security-Policy intact. After changing HTML classes, rebuild it with:

```bash
npx tailwindcss@3.4.17 -c tailwind.config.js -i tailwind.input.css -o static/tailwind.css --minify
```

## 🔒 Reproducible installs

Python dependencies are pinned in `requirements.txt` with a resolved `requirements.lock.txt`
(`uv pip compile requirements.txt -o requirements.lock.txt`). Node build tooling is pinned in
`package.json` and `package-lock.json`.

## 🧪 Testing

```bash
python -m pytest
```

## 📝 License & Credits

This project is a functional clone inspired by [diskeatup.site](https://diskeatup.site). It's designed for educational purposes and personal use.

### Technologies Used
- **Python 3.8+** - Backend logic
- **Tailwind CSS** - Frontend styling
- **winshell** - Windows Recycle Bin integration
- **psutil** - System monitoring
- **Plus Jakarta Sans** - Typography

## 🤝 Contributing

Contributions are welcome! Here's how you can help:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

### Areas for Improvement
- GUI improvements
- Additional file filters
- Cloud storage integration
- Scheduled automatic cleaning
- Mobile companion app

## 📞 Support

For issues or questions:
- Review error logs in console output
- Check troubleshooting section above
- Ensure all dependencies are installed

## 🎉 Success!

Once you've cleaned up:
- Empty your Recycle Bin to permanently free space
- Schedule regular scans (monthly recommended)
- Keep important files backed up elsewhere

---

**Made with ❤️ for cleaner, faster computers**

*Disclaimer: Always backup important data before running cleanup tools. While EatUp moves files to Recycle Bin for safety, users are responsible for their own data management decisions.*
