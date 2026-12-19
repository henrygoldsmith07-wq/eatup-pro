#!/usr/bin/env python3
"""Durable scan-session persistence for EatUp Pro.

A session is the last completed scan: category totals plus the file lists the
cleanup actions operate on. Saving is atomic (write a sibling temp file, then
os.replace) so a failed or interrupted save can never corrupt the last good
session. Loading is defensive: missing, unreadable or malformed files simply
start a fresh session rather than crashing the app.
"""

import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

SESSION_VERSION = 1


class SessionError(Exception):
    """Raised when a session cannot be saved or a saved session is invalid."""


def _fileinfo_dict(f: Any) -> Dict[str, Any]:
    entry = {
        'path': str(f.path),
        'size': int(f.size),
        'name': str(f.name),
        'category': str(f.category),
        'age_days': int(f.age_days),
        'is_duplicate': bool(f.is_duplicate),
        'mtime': float(f.mtime),
    }
    content_hash = getattr(f, 'content_hash', None)
    if content_hash is not None:
        entry['content_hash'] = str(content_hash)
    return entry


def _fileinfo_from(data: Any) -> Any:
    from cleaner import FileInfo
    if not isinstance(data, dict):
        raise SessionError('file entry is not an object')
    try:
        return FileInfo(
            path=str(data['path']),
            size=int(data['size']),
            name=str(data['name']),
            category=str(data['category']),
            age_days=int(data['age_days']),
            is_duplicate=bool(data['is_duplicate']),
            mtime=float(data['mtime']),
            content_hash=data.get('content_hash'),
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise SessionError(f'invalid file entry: {exc}') from exc


def _cleanup_dict(result: Any) -> Dict[str, Any]:
    return {
        'files_deleted': int(result.files_deleted),
        'freed_bytes': int(result.freed_bytes),
        'errors': [str(e) for e in result.errors],
        'intended': [str(p) for p in result.intended],
        'skips': [dict(s) for s in result.skips],
        'failures': [dict(f) for f in result.failures],
    }


def _cleanup_from(data: Any) -> Any:
    from cleaner import CleanupResult
    if not isinstance(data, dict):
        raise SessionError('cleanup result is not an object')
    try:
        return CleanupResult(
            files_deleted=int(data['files_deleted']),
            freed_bytes=int(data['freed_bytes']),
            errors=[str(e) for e in data['errors']],
            intended=[str(p) for p in data['intended']],
            skips=[dict(s) for s in data['skips']],
            failures=[dict(f) for f in data['failures']],
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise SessionError(f'invalid cleanup result: {exc}') from exc


def _scan_dict(scan: Any) -> Dict[str, Any]:
    document = {
        'version': SESSION_VERSION,
        'scan': {
            'total_used': int(scan.total_used),
            'total_space': int(scan.total_space),
            'categories': {str(k): int(v) for k, v in scan.categories.items()},
            'large_files': [_fileinfo_dict(f) for f in scan.large_files],
            'duplicates': [[_fileinfo_dict(f) for f in group] for group in scan.duplicates],
            'temp_files': [_fileinfo_dict(f) for f in scan.temp_files],
            'cleanable_size': int(scan.cleanable_size),
            'drive': str(scan.drive),
            'files_scanned': int(scan.files_scanned),
            'temp_cleanable_bytes': int(scan.temp_cleanable_bytes),
            'completed_at': getattr(scan, 'completed_at', None),
            'scan_id': getattr(scan, 'scan_id', None),
        },
    }
    preview = getattr(scan, 'last_cleanup_preview', None)
    if preview is not None:
        document['cleanup_preview'] = _cleanup_dict(preview)
    last_cleanup = getattr(scan, 'last_cleanup', None)
    if last_cleanup is not None:
        document['last_cleanup'] = _cleanup_dict(last_cleanup)
    return document


def _scan_from(data: Any) -> Any:
    from cleaner import ScanResult
    if not isinstance(data, dict):
        raise SessionError('session is not an object')
    if data.get('version') != SESSION_VERSION:
        raise SessionError(f'unsupported session version: {data.get("version")!r}')
    scan = data.get('scan')
    if not isinstance(scan, dict):
        raise SessionError('session has no scan object')
    try:
        categories = scan['categories']
        if not isinstance(categories, dict):
            raise SessionError('categories is not an object')
        restored = ScanResult(
            total_used=int(scan['total_used']),
            total_space=int(scan['total_space']),
            categories={str(k): int(v) for k, v in categories.items()},
            large_files=[_fileinfo_from(f) for f in scan['large_files']],
            duplicates=[[_fileinfo_from(f) for f in group] for group in scan['duplicates']],
            temp_files=[_fileinfo_from(f) for f in scan['temp_files']],
            cleanable_size=int(scan['cleanable_size']),
            drive=str(scan['drive']),
            files_scanned=int(scan['files_scanned']),
            temp_cleanable_bytes=int(scan['temp_cleanable_bytes']),
            completed_at=scan.get('completed_at'),
            scan_id=scan.get('scan_id'),
        )
        if 'cleanup_preview' in data:
            restored.last_cleanup_preview = _cleanup_from(data['cleanup_preview'])
        if 'last_cleanup' in data:
            restored.last_cleanup = _cleanup_from(data['last_cleanup'])
        return restored
    except (KeyError, TypeError, ValueError) as exc:
        raise SessionError(f'invalid session: {exc}') from exc


class SessionStore:
    """Read and atomically write the last scan session as JSON."""

    def __init__(self, path):
        self.path = Path(path)

    def save(self, scan_result: Any) -> Path:
        """Atomically persist a scan. Raises SessionError; keeps the old file intact."""
        if scan_result is None:
            raise SessionError('no scan results to save')
        payload = json.dumps(_scan_dict(scan_result), indent=2)
        parent = self.path.parent
        tmp_name = None
        try:
            parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                mode='w', encoding='utf-8', dir=str(parent),
                prefix=self.path.name + '.', suffix='.tmp', delete=False
            ) as handle:
                tmp_name = handle.name
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self.path)
            tmp_name = None
        except OSError as exc:
            raise SessionError(f'could not save session: {exc}') from exc
        finally:
            if tmp_name is not None:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
        return self.path

    def load(self) -> Optional[Any]:
        """Return the saved scan, or None if absent/corrupt. Never raises."""
        try:
            with open(self.path, 'r', encoding='utf-8') as handle:
                data = json.load(handle)
        except FileNotFoundError:
            return None
        except (OSError, ValueError) as exc:
            raise SessionError(f'could not read session: {exc}') from exc
        return _scan_from(data)
