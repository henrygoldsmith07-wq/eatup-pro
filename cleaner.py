#!/usr/bin/env python3
"""
EatUp Pro - Disk Cleanup Tool
A modern, safe disk space analyzer and cleaner for Windows
"""

import os
import sys
import json
import shutil
import hashlib
from datetime import datetime
from pathlib import Path
from typing import List, Dict, Any, Iterable, Optional, Callable
from dataclasses import dataclass, field
import psutil  # System monitoring

from session import SessionStore, SessionError
from whitelist import Whitelist, WhitelistError

try:
    import winshell  # Windows Recycle Bin integration
except ImportError:  # Non-Windows: scanning works, deletion is unavailable
    winshell = None


# Prime the non-blocking CPU sampler; the first read otherwise returns a
# meaningless 0 and reporting previously blocked for a full second.
psutil.cpu_percent(interval=None)

class ScanCancelled(Exception):
    """Raised when a scan is stopped at the caller's request."""


GB = 1024 ** 3
LARGE_FILE_BYTES = GB
DUPLICATE_MIN_BYTES = 1024 ** 2
TEMP_MIN_AGE_DAYS = 1  # Leave files a running program may still be writing

CATEGORIES = ('Applications', 'Videos', 'Documents', 'Images', 'Music',
              'Downloads', 'System', 'Temporary', 'Other')

VIDEO_EXTS = {'.mp4', '.avi', '.mkv', '.mov', '.wmv', '.flv', '.m4v'}
DOC_EXTS = {'.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.rtf', '.txt'}
IMG_EXTS = {'.jpg', '.jpeg', '.png', '.gif', '.bmp', '.svg', '.webp', '.raw'}
MUSIC_EXTS = {'.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a'}
APP_EXTS = {'.exe', '.msi', '.dll', '.sys', '.drv'}

# Directory names are matched against whole path components (lowercased),
# never as substrings: "Temp" must not match "Templates" or "Contemporary".
SYSTEM_DIRS = {'windows', 'program files', 'program files (x86)', 'programdata',
               'system volume information', '$windows.~bt', '$windows.~ws'}
TRASH_DIRS = {'$recycle.bin'}
DOWNLOAD_DIRS = {'downloads'}
# Known temp locations as consecutive path components: anything named "tmp"
# deeper in the tree (e.g. node_modules/tmp) may belong to an application.
TEMP_LOCATIONS = (('appdata', 'local', 'temp'), ('windows', 'temp'))
ROOT_TEMP_DIRS = {'temp', 'tmp'}
TEMP_SUFFIXES = {'.tmp', '.temp', '.crdownload', '.part'}
TEMP_PREFIXES = ('~$',)  # Office owner/lock files


@dataclass
class FileInfo:
    """File information structure"""
    path: str
    size: int
    name: str
    category: str
    age_days: int = 0
    is_duplicate: bool = False
    mtime: float = 0.0  # guards against a same-size replacement after the scan
    content_hash: Optional[str] = None  # detects a same-size, same-time replacement


@dataclass
class ScanResult:
    """Scan result container"""
    total_used: int
    total_space: int
    categories: Dict[str, int]
    large_files: List[FileInfo]
    duplicates: List[List[FileInfo]]
    temp_files: List[FileInfo]
    cleanable_size: int
    drive: str = 'C:'
    files_scanned: int = 0
    # Full temp total, including files beyond the capped temp_files list. Kept
    # separately so cleanable_size stays correct after cleanup or duplicate scans.
    temp_cleanable_bytes: int = 0
    # Identity of the scan that produced these results. The API fills scan_id;
    # completed_at is recorded once, when the scan finishes.
    completed_at: Optional[str] = None
    scan_id: Optional[str] = None


@dataclass
class CleanupResult:
    """Outcome of a cleanup operation"""
    freed_bytes: int = 0
    files_deleted: int = 0
    errors: List[str] = field(default_factory=list)
    # Intended actions are paths the adapter was asked to act on (or would be
    # asked to act on in a preview). Skips and failures explain why a path was
    # not acted on, so a saved preview can be revalidated safely.
    intended: List[str] = field(default_factory=list)
    skips: List[Dict[str, str]] = field(default_factory=list)
    failures: List[Dict[str, str]] = field(default_factory=list)

    def merge(self, other: 'CleanupResult') -> 'CleanupResult':
        self.freed_bytes += other.freed_bytes
        self.files_deleted += other.files_deleted
        self.errors.extend(other.errors)
        self.intended.extend(other.intended)
        self.skips.extend(other.skips)
        self.failures.extend(other.failures)
        return self


def drive_root(drive: str) -> str:
    """'C:' means the current directory on C: to Windows; scan its root instead."""
    if len(drive) == 2 and drive[1] == ':':
        return drive + os.sep
    return drive


def move_to_recycle_bin(path: str):
    """Delete through the Recycle Bin, or record the intent in test mode.

    EATUP_RECYCLE_LOG turns the delete into a recording-only adapter: the
    intended action is appended as JSONL and the file is never touched. This
    lets the CLI be exercised end to end without deleting user data.
    """
    log_path = os.getenv('EATUP_RECYCLE_LOG')
    if log_path:
        fail_on = os.getenv('EATUP_RECYCLE_FAIL_CONTAINS', '')
        if fail_on and fail_on in str(path):
            raise OSError(f"injected adapter failure for {path}")
        with open(log_path, 'a', encoding='utf-8') as handle:
            handle.write(json.dumps({
                'path': str(path),
                'timestamp': datetime.now().isoformat(),
            }) + '\n')
        return
    if winshell is None:
        raise RuntimeError("Recycle Bin support requires winshell (Windows only)")
    # The app shows its own confirmation, so suppress per-file shell dialogs
    winshell.delete_file(path, allow_undo=True, no_confirm=True, silent=True)


class EatUpCleaner:
    """Main disk cleanup engine"""

    def __init__(self):
        self.scan_results: Optional[ScanResult] = None
        self.files_scanned = 0  # Live progress counter for the API

    def scan_drive(self, drive: str = "C:", max_depth: int = 5,
                   should_abort: Optional[Callable[[], bool]] = None) -> ScanResult:
        """Scan specified drive for storage analysis"""
        print(f"🔍 Scanning {drive} drive...")

        if should_abort and should_abort():
            raise ScanCancelled("Scan cancelled before it started")

        root_dir = drive_root(drive)
        usage = shutil.disk_usage(root_dir)
        categories = {name: 0 for name in CATEGORIES}
        large_files = []
        temp_files = []
        now = datetime.now().timestamp()
        self.files_scanned = 0

        for root, dirs, files in self._walk(root_dir, max_depth):
            if should_abort and should_abort():
                raise ScanCancelled("Scan cancelled while walking the drive")
            for filename in files:
                filepath = Path(root) / filename
                try:
                    file_stat = filepath.stat()
                except OSError:
                    continue  # Skip inaccessible files

                file_size = file_stat.st_size
                age_days = int((now - file_stat.st_mtime) / 86400)
                category = self._classify_file(filepath)
                categories[category] += file_size

                if file_size >= LARGE_FILE_BYTES:
                    large_files.append(FileInfo(str(filepath), file_size, filename, category,
                                                age_days, mtime=file_stat.st_mtime))

                if category == 'Temporary' and age_days >= TEMP_MIN_AGE_DAYS:
                    temp_files.append(FileInfo(str(filepath), file_size, filename, 'Temporary',
                                               age_days, mtime=file_stat.st_mtime))

                self.files_scanned += 1
                if self.files_scanned % 1000 == 0:
                    print(f"⏳ Scanned {self.files_scanned} files...", end='\r')

        large_files.sort(key=lambda f: f.size, reverse=True)
        temp_files.sort(key=lambda f: f.size, reverse=True)
        temp_total = sum(f.size for f in temp_files)

        self.scan_results = ScanResult(
            total_used=usage.used,
            total_space=usage.total,
            categories=categories,
            large_files=large_files[:100],  # Keep the 100 largest
            duplicates=[],  # Filled by find_duplicates()
            temp_files=temp_files[:500],  # Keep the 500 largest
            cleanable_size=temp_total,
            drive=drive,
            files_scanned=self.files_scanned,
            temp_cleanable_bytes=temp_total,
            completed_at=datetime.now().isoformat()
        )

        print(f"\n✅ Scan complete! Found {self.files_scanned} files")
        return self.scan_results

    @staticmethod
    def _walk(root_dir: str, max_depth: int, skip_dirs: Iterable[str] = ()):
        """os.walk limited to max_depth levels below root_dir, pruning skip_dirs"""
        skip = set(skip_dirs)
        for root, dirs, files in os.walk(root_dir, topdown=True):
            rel = os.path.relpath(root, root_dir)
            depth = 0 if rel == '.' else rel.count(os.sep) + 1
            if depth >= max_depth:
                dirs.clear()
            elif skip:
                dirs[:] = [d for d in dirs if d.lower() not in skip]
            yield root, dirs, files

    @staticmethod
    def _classify_file(filepath: Path) -> str:
        """Classify file into category based on extension and path"""
        parts = [p.lower() for p in filepath.parts[:-1]]
        if EatUpCleaner._is_temp_file(filepath, parts):
            return 'Temporary'
        if set(parts) & (SYSTEM_DIRS | TRASH_DIRS):
            return 'System'
        if set(parts) & DOWNLOAD_DIRS:
            return 'Downloads'
        
        ext = filepath.suffix.lower()
        if ext in VIDEO_EXTS:
            return 'Videos'
        if ext in DOC_EXTS:
            return 'Documents'
        if ext in IMG_EXTS:
            return 'Images'
        if ext in MUSIC_EXTS:
            return 'Music'
        if ext in APP_EXTS:
            return 'Applications'
        return 'Other'
    
    @staticmethod
    def _is_temp_file(filepath: Path, parts: Optional[List[str]] = None) -> bool:
        """Identify temporary files that are safe to recycle"""
        if parts is None:
            parts = [p.lower() for p in filepath.parts[:-1]]
        if set(parts) & TRASH_DIRS:
            return False  # Already in the Recycle Bin
        if len(parts) > 1 and parts[1] in ROOT_TEMP_DIRS:
            return True  # e.g. C:\Temp
        for location in TEMP_LOCATIONS:
            n = len(location)
            if any(tuple(parts[i:i + n]) == location for i in range(len(parts) - n + 1)):
                return True
        if set(parts) & SYSTEM_DIRS:
            return False  # Stray .tmp files under system dirs may be in use
        name = filepath.name.lower()
        return filepath.suffix.lower() in TEMP_SUFFIXES or name.startswith(TEMP_PREFIXES)
    
    def find_duplicates(self, chunk_size: int = 65536, max_depth: int = 5,
                        should_abort: Optional[Callable[[], bool]] = None) -> List[List[FileInfo]]:
        """Find duplicate files (>= 1 MB, outside system dirs) by content hash"""
        print("🔎 Finding duplicate files...")
        if should_abort and should_abort():
            raise ScanCancelled("Scan cancelled before hashing started")

        if not self.scan_results:
            self.scan_drive()

        root_dir = drive_root(self.scan_results.drive)
        now = datetime.now().timestamp()

        # Only files of identical size can be duplicates, so group by size first
        size_groups: Dict[int, List[FileInfo]] = {}
        for root, dirs, files in self._walk(root_dir, max_depth, SYSTEM_DIRS | TRASH_DIRS):
            if should_abort and should_abort():
                raise ScanCancelled("Scan cancelled while grouping files")
            for filename in files:
                filepath = Path(root) / filename
                try:
                    file_stat = filepath.stat()
                except OSError:
                    continue
                if file_stat.st_size < DUPLICATE_MIN_BYTES:
                    continue
                category = self._classify_file(filepath)
                # Temporary files are already counted (and cleaned) as temp.
                # Including them here would double-count the same bytes.
                if category == 'Temporary':
                    continue
                size_groups.setdefault(file_stat.st_size, []).append(FileInfo(
                    path=str(filepath),
                    size=file_stat.st_size,
                    name=filename,
                    category=category,
                    age_days=int((now - file_stat.st_mtime) / 86400),
                    mtime=file_stat.st_mtime
                ))

        duplicates = []
        hashes_computed = 0
        for files in size_groups.values():
            if should_abort and should_abort():
                raise ScanCancelled("Scan cancelled while hashing files")
            if len(files) < 2:
                continue

            hash_groups: Dict[str, List[FileInfo]] = {}
            for file_info in files:
                hash_value = self._compute_file_hash(file_info.path, chunk_size)
                if hash_value is None:
                    continue  # Unreadable files must never be grouped together
                hashes_computed += 1
                file_info.content_hash = hash_value
                hash_groups.setdefault(hash_value, []).append(file_info)

            for dup_files in hash_groups.values():
                if len(dup_files) >= 2:
                    # Oldest copy first: it is the one cleanup keeps
                    dup_files.sort(key=lambda f: f.age_days, reverse=True)
                    for f in dup_files[1:]:
                        f.is_duplicate = True
                    duplicates.append(dup_files)

        self.scan_results.duplicates = duplicates
        self._refresh_cleanable_size()

        print(f"✅ Found {len(duplicates)} duplicate groups ({hashes_computed} hashes computed)")
        return duplicates

    def _refresh_cleanable_size(self):
        """Recompute cleanable space from the tracked temp total and live duplicates"""
        if self.scan_results is None:
            return
        self.scan_results.cleanable_size = (
            self.scan_results.temp_cleanable_bytes + self.duplicate_bytes()
        )

    def duplicate_bytes(self) -> int:
        """Bytes reclaimable by keeping one copy of each duplicate group"""
        if not self.scan_results:
            return 0
        return sum(f.size for group in self.scan_results.duplicates for f in group[1:])

    @staticmethod
    def _compute_file_hash(filepath: str, chunk_size: int = 65536) -> Optional[str]:
        """Compute MD5 hash of a file (fast for duplicate detection), None if unreadable"""
        hash_md5 = hashlib.md5()
        try:
            with open(filepath, "rb") as f:
                for chunk in iter(lambda: f.read(chunk_size), b""):
                    hash_md5.update(chunk)
            return hash_md5.hexdigest()
        except OSError:
            return None

    def get_temp_files_list(self, limit: int = 100) -> List[FileInfo]:
        """Get list of temporary files"""
        if not self.scan_results:
            return []
        return self.scan_results.temp_files[:limit]

    @staticmethod
    def _still_matches(file_info: FileInfo) -> bool:
        """Has this file stayed the same since it was scanned?"""
        try:
            current = os.stat(file_info.path)
        except OSError:
            return False
        if current.st_size != file_info.size:
            return False
        if file_info.mtime and abs(current.st_mtime - file_info.mtime) > 1:
            return False
        # A replacement can keep both size and mtime. Only the content hash
        # proves it is still the vetted file.
        if getattr(file_info, 'content_hash', None):
            return EatUpCleaner._compute_file_hash(file_info.path) == file_info.content_hash
        return True

    @staticmethod
    def _skip_reason(file_info: FileInfo) -> str:
        """Explain why a scanned candidate can no longer be acted on."""
        try:
            current = os.stat(file_info.path)
        except OSError:
            return 'missing'
        if current.st_size != file_info.size:
            return 'candidate_modified'
        if file_info.mtime and abs(current.st_mtime - file_info.mtime) > 1:
            return 'candidate_modified'
        if (getattr(file_info, 'content_hash', None)
                and EatUpCleaner._compute_file_hash(file_info.path) != file_info.content_hash):
            return 'candidate_replaced'
        return 'candidate_modified'

    @staticmethod
    def _recycle_files(files: List[FileInfo], dry_run: bool,
                       skip_reason: Optional[str] = None,
                       exclusions: Optional[Whitelist] = None,
                       allowed_paths: Optional[set] = None) -> CleanupResult:
        """Move files to the Recycle Bin, recording every skip and failure.

        A path on the exclusion list is never passed to the adapter: like
        BleachBit's whitelist, it is skipped in previews and in real cleanups.
        When ``allowed_paths`` is supplied, only paths the user reviewed may be
        acted on; anything added to a scan after that review is skipped and is
        never handed to the deletion adapter.
        """
        if exclusions is None:
            exclusions = whitelist_store()
        # Fail closed before touching anything: a damaged exclusion list must
        # never be mistaken for an empty one once deletion has begun.
        exclusions.load()
        result = CleanupResult()
        for file_info in files:
            # Report the more specific protection reason first. Both checks skip
            # the file before the adapter, so ordering cannot allow a deletion.
            if exclusions.is_excluded(file_info.path):
                result.skips.append({'path': file_info.path, 'reason': 'excluded'})
                continue
            if allowed_paths is not None and file_info.path not in allowed_paths:
                result.skips.append({'path': file_info.path, 'reason': 'not_in_preview'})
                continue
            if not EatUpCleaner._still_matches(file_info):
                result.skips.append({
                    'path': file_info.path,
                    'reason': skip_reason or EatUpCleaner._skip_reason(file_info),
                })
                continue
            if not dry_run:
                try:
                    move_to_recycle_bin(file_info.path)
                except FileNotFoundError:
                    result.skips.append({'path': file_info.path, 'reason': 'missing'})
                    continue
                except Exception as e:
                    result.failures.append({'path': file_info.path, 'error': str(e)})
                    result.errors.append(f"{file_info.path}: {e}")
                    print(f"  ⚠️  Could not delete {file_info.path}: {e}")
                    continue
                print(f"  📦 Moved to Recycle Bin: {file_info.name}")
            result.intended.append(file_info.path)
            result.freed_bytes += file_info.size
            result.files_deleted += 1
        return result

    @staticmethod
    def _remaining(files: List[FileInfo]) -> List[FileInfo]:
        return [f for f in files if os.path.exists(f.path)]

    def cleanup_temp_files(self, dry_run: bool = False,
                           allowed_paths: Optional[set] = None) -> CleanupResult:
        """Move scanned temporary files to the Recycle Bin"""
        print("🗑️ Cleaning temporary files...")
        if not self.scan_results:
            return CleanupResult()

        result = self._recycle_files(self.scan_results.temp_files, dry_run,
                                     exclusions=whitelist_store(),
                                     allowed_paths=allowed_paths)
        setattr(self.scan_results, 'last_cleanup_preview' if dry_run else 'last_cleanup', result)
        if not dry_run:
            # A recording adapter leaves the file in place, so trust the intent
            # log rather than filesystem existence when pruning the session.
            done = set(result.intended)
            self.scan_results.temp_files = [
                f for f in self.scan_results.temp_files
                if f.path not in done and os.path.exists(f.path)
            ]
            self.scan_results.temp_cleanable_bytes = max(
                0, self.scan_results.temp_cleanable_bytes - result.freed_bytes
            )
            self._refresh_cleanable_size()

        print(f"✅ Freed {result.freed_bytes / GB:.2f} GB ({result.files_deleted} files)")
        return result

    def cleanup_duplicates(self, dry_run: bool = False,
                           allowed_paths: Optional[set] = None) -> CleanupResult:
        """Remove all but the oldest copy; revalidate every group before acting."""
        print("🔄 Removing duplicate files...")
        result = CleanupResult()

        if not self.scan_results or not self.scan_results.duplicates:
            print("No duplicates found")
            if self.scan_results:
                setattr(self.scan_results, 'last_cleanup_preview' if dry_run else 'last_cleanup', result)
            return result

        # A group is only safe to act on if the copy we intend to keep is still
        # the exact file we scanned. If the keeper changed or vanished, every
        # candidate in that group is ambiguous and must be skipped with a reason.
        exclusions = whitelist_store()
        surviving_groups = []
        for group in self.scan_results.duplicates:
            keeper = group[0]
            if not os.path.exists(keeper.path):
                result.skips.extend({'path': f.path, 'reason': 'keeper_missing'}
                                    for f in group[1:])
                if dry_run:
                    surviving_groups.append(group)
                continue
            if not self._still_matches(keeper):
                result.skips.extend({'path': f.path, 'reason': 'keeper_changed'}
                                    for f in group[1:])
                if dry_run:
                    surviving_groups.append(group)
                continue

            group_result = self._recycle_files(group[1:], dry_run, exclusions=exclusions,
                                               allowed_paths=allowed_paths)
            result.merge(group_result)
            if dry_run:
                surviving_groups.append(group)
            else:
                done = set(group_result.intended)
                remaining = [
                    f for f in group
                    if f.path not in done and os.path.exists(f.path)
                ]
                if len(remaining) > 1 and self._still_matches(remaining[0]):
                    surviving_groups.append(remaining)

        setattr(self.scan_results, 'last_cleanup_preview' if dry_run else 'last_cleanup', result)
        if not dry_run:
            self.scan_results.duplicates = surviving_groups
            self._refresh_cleanable_size()

        print(f"✅ Freed {result.freed_bytes / GB:.2f} GB ({result.files_deleted} files)")
        return result

    def cleanup_large_files(self, min_size_gb: float = 1, dry_run: bool = False,
                            allowed_paths: Optional[set] = None) -> CleanupResult:
        """Remove files larger than specified size"""
        print(f"💾 Removing files larger than {min_size_gb} GB...")
        if not self.scan_results:
            return CleanupResult()

        targets = [f for f in self.scan_results.large_files if f.size >= min_size_gb * GB]
        result = self._recycle_files(targets, dry_run, exclusions=whitelist_store(),
                                     allowed_paths=allowed_paths)
        setattr(self.scan_results, 'last_cleanup_preview' if dry_run else 'last_cleanup', result)
        if not dry_run:
            done = set(result.intended)
            self.scan_results.large_files = [
                f for f in self.scan_results.large_files
                if f.path not in done and os.path.exists(f.path)
            ]

        print(f"✅ Freed {result.freed_bytes / GB:.2f} GB ({result.files_deleted} files)")
        return result

    def smart_cleanup(self, dry_run: bool = False,
                      allowed_paths: Optional[set] = None) -> CleanupResult:
        """Perform intelligent cleanup with highest priority items first"""
        print("⚡ Performing Smart Cleanup...")

        # Priority 1: Temporary files (safest), Priority 2: Duplicates (high impact)
        result = self.cleanup_temp_files(dry_run, allowed_paths=allowed_paths)
        result.merge(self.cleanup_duplicates(dry_run, allowed_paths=allowed_paths))
        if self.scan_results:
            setattr(self.scan_results,
                    'last_cleanup_preview' if dry_run else 'last_cleanup', result)

        print(f"🎯 Total Freed: {result.freed_bytes / GB:.2f} GB")
        return result

    def get_system_stats(self) -> Dict[str, Any]:
        """Get current system statistics"""
        return {
            'cpu_percent': psutil.cpu_percent(interval=None),
            'memory_percent': psutil.virtual_memory().percent,
            'disk_percent': psutil.disk_usage(os.path.abspath(os.sep)).percent,
            'uptime': psutil.boot_time(),
            'timestamp': datetime.now().isoformat()
        }

    @staticmethod
    def _cleanup_report(result: Optional[CleanupResult]) -> Optional[Dict[str, Any]]:
        """JSON view of a preview or completed cleanup, with every exception listed."""
        if result is None:
            return None
        return {
            'files_deleted': result.files_deleted,
            'freed_bytes': result.freed_bytes,
            'intended_actions': list(result.intended),
            'skips': [dict(skip) for skip in result.skips],
            'adapter_failures': [dict(failure) for failure in result.failures],
            'errors': list(result.errors),
        }

    def build_report(self) -> Optional[Dict[str, Any]]:
        """Summarize scan results as a JSON-serializable dict"""
        if not self.scan_results:
            return None
        results = self.scan_results
        return {
            'scan_date': results.completed_at or datetime.now().isoformat(),
            'scan_id': results.scan_id,
            'drive': results.drive,
            'total_used_gb': results.total_used / GB,
            'total_space_gb': results.total_space / GB,
            'utilization_percent': (results.total_used / results.total_space * 100) if results.total_space else 0,
            'categories': {k: v / GB for k, v in results.categories.items()},
            'files_scanned': results.files_scanned,
            'large_files_count': len(results.large_files),
            'duplicate_groups': len(results.duplicates),
            'temp_files_count': len(results.temp_files),
            'cleanable_gb': results.cleanable_size / GB,
            'cleanup_preview': self._cleanup_report(getattr(results, 'last_cleanup_preview', None)),
            'last_cleanup': self._cleanup_report(getattr(results, 'last_cleanup', None)),
            'system_stats': self.get_system_stats()
        }

    def export_report(self, filename: str = None) -> Optional[str]:
        """Export scan results to a JSON report file, returning its path"""
        report = self.build_report()
        if report is None:
            print("❌ No scan results available")
            return None

        if filename is None:
            filename = f"eatup_scan_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
        with open(filename, 'w') as f:
            json.dump(report, f, indent=2)

        print(f"📊 Report saved to {filename}")
        return filename


def session_store() -> SessionStore:
    """Session file location; overridable for tests or a portable install."""
    configured = os.getenv('EATUP_SESSION_PATH')
    if configured:
        return SessionStore(configured)
    return SessionStore(Path(__file__).resolve().parent / 'data' / 'scan_session.json')


def whitelist_store() -> Whitelist:
    """Exclusion-list location; overridable for tests or a portable install."""
    configured = os.getenv('EATUP_WHITELIST_PATH')
    if configured:
        return Whitelist(configured)
    return Whitelist(Path(__file__).resolve().parent / 'data' / 'whitelist.json')


def check_whitelist() -> None:
    """Block a cleanup before it starts when the exclusion list is untrusted."""
    whitelist_store().load()


def _save_session(cleaner: 'EatUpCleaner') -> None:
    """Persist after a change; a failed save must never stop the cleanup flow."""
    try:
        session_store().save(cleaner.scan_results)
    except SessionError as exc:
        print(f"  ⚠️  {exc} — keeping results in memory only")


def _load_session(cleaner: 'EatUpCleaner') -> bool:
    """Restore a saved scan. Returns True when a session was restored."""
    try:
        results = session_store().load()
    except SessionError as exc:
        print(f"  ⚠️  {exc} — starting with a fresh session")
        return False
    if results is None:
        return False
    cleaner.scan_results = results
    return True


def _confirm_cleanup(preview: CleanupResult, files: List[FileInfo] = ()) -> bool:
    """Show an itemised preview of what a cleanup would do, then ask.

    Mirrors the review step in comparable cleaners: list the files that would
    be acted on and explain every candidate that was left alone, so the user
    can decide with full information.
    """
    limit = 10
    if preview.intended or files:
        print("Would act on:")
        for path in preview.intended[:limit]:
            print(f"  • {path}")
        for f in files[:limit]:
            print(f"  • {f.path} ({f.size / GB:.2f} GB)")
    protected = [s for s in preview.skips if s.get('reason') == 'excluded']
    changed = [s for s in preview.skips if s.get('reason') != 'excluded']
    if protected:
        print("Protected (on the exclusion list):")
        for skip in protected[:limit]:
            print(f"  • {skip['path']} — {skip['reason']}")
    if changed:
        print("Skipped (changed since scan or ambiguous):")
        for skip in changed[:limit]:
            print(f"  • {skip['path']} — {skip['reason']}")
    if preview.failures:
        print("Adapter failures:")
        for failure in preview.failures[:limit]:
            print(f"  • {failure['path']} — {failure['error']}")
    if preview.files_deleted == 0:
        print("Nothing to clean up.")
        return False
    answer = input(f"\nMove {preview.files_deleted} files ({preview.freed_bytes / GB:.2f} GB) "
                   f"to the Recycle Bin? [y/N]: ").strip().lower()
    return answer == 'y'


def main(argv=None):
    """Main CLI interface. An optional first argument is the drive/folder to scan."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='replace')

    args = list(sys.argv[1:] if argv is None else argv)
    drive = args[0] if args else "C:"
    if not drive.strip():
        drive = "C:"

    print("=" * 60)
    print("   EATUP PRO - Disk Cleanup Tool")
    print("=" * 60)
    print(f"Target: {drive}")
    print()

    cleaner = EatUpCleaner()
    if _load_session(cleaner):
        print(f"Resumed saved session: {cleaner.scan_results.files_scanned} files, "
              f"{cleaner.scan_results.cleanable_size / GB:.2f} GB cleanable")

    while True:
        print("\nMenu:")
        print("1. Scan Drive")
        print("2. Find Duplicates")
        print("3. Cleanup Temp Files")
        print("4. Cleanup Large Files")
        print("5. Smart Cleanup (All)")
        print("6. Export Report")
        print("7. Exit")
        print("8. Save Session")
        print("9. Reload Session")
        print("10. Protect Path (never clean)")
        print("11. Unprotect Path")
        print("12. List Protected Paths")

        choice = input("\nEnter choice (1-12): ").strip()

        if choice in ('3', '4', '5'):
            if not cleaner.scan_results:
                print("Run a scan first (option 1)")
                continue
            try:
                check_whitelist()
            except WhitelistError as exc:
                print(f"  ⚠️  Cleanup blocked: {exc}")
                print("  No files were changed. Repair or remove the exclusion list and retry.")
                continue

        if choice == '1':
            cleaner.scan_drive(drive)
            _save_session(cleaner)
        elif choice == '2':
            cleaner.find_duplicates()
            _save_session(cleaner)
        elif choice == '3':
            if _confirm_cleanup(cleaner.cleanup_temp_files(dry_run=True)):
                cleaner.cleanup_temp_files()
                _save_session(cleaner)
        elif choice == '4':
            large = cleaner.scan_results.large_files
            if _confirm_cleanup(cleaner.cleanup_large_files(min_size_gb=1, dry_run=True), large):
                cleaner.cleanup_large_files(min_size_gb=1)
                _save_session(cleaner)
        elif choice == '5':
            if _confirm_cleanup(cleaner.smart_cleanup(dry_run=True)):
                cleaner.smart_cleanup()
                _save_session(cleaner)
        elif choice == '6':
            cleaner.export_report()
        elif choice == '8':
            if cleaner.scan_results:
                try:
                    path = session_store().save(cleaner.scan_results)
                    print(f"Session saved to {path}")
                except SessionError as exc:
                    print(f"  ⚠️  {exc} — results are still in memory")
            else:
                print("Run a scan first (option 1)")
        elif choice == '9':
            if _load_session(cleaner):
                print(f"Session reloaded: {cleaner.scan_results.files_scanned} files, "
                      f"{cleaner.scan_results.cleanable_size / GB:.2f} GB cleanable")
            else:
                print("No saved session found")
        elif choice == '10':
            path = input("Path to protect: ").strip()
            if path:
                try:
                    whitelist_store().add(path)
                    print(f"Protected: {path}")
                except WhitelistError as exc:
                    print(f"  ⚠️  {exc}")
                    print("  Repair or remove the exclusion list before changing protections.")
                except OSError as exc:
                    print(f"  ⚠️  Could not save protection: {exc}")
        elif choice == '11':
            path = input("Path to unprotect: ").strip()
            if path:
                try:
                    whitelist_store().remove(path)
                    print(f"Unprotected: {path}")
                except WhitelistError as exc:
                    print(f"  ⚠️  {exc}")
                    print("  Repair or remove the exclusion list before changing protections.")
                except OSError as exc:
                    print(f"  ⚠️  Could not update protection: {exc}")
        elif choice == '12':
            try:
                entries = whitelist_store().entries
            except WhitelistError as exc:
                print(f"  ⚠️  {exc}")
                print("  Repair or remove the exclusion list to see protected paths.")
                continue
            if entries:
                print("Protected paths:")
                for entry in entries:
                    print(f"  • {entry}")
            else:
                print("No protected paths")
        elif choice == '7':
            print("Goodbye!")
            break
        else:
            print("Invalid choice")


if __name__ == "__main__":
    main()
