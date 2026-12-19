#!/usr/bin/env python3
"""Persistent exclusion list for EatUp Pro cleanup.

A path (file or folder) on this list is never handed to the Recycle Bin
adapter, in a preview or in a real cleanup. The idea follows the whitelist
behaviour documented by BleachBit ("Files and folders added to the whitelist
will be skipped during preview and during cleaning") and the CCleaner exclude
list ("that file ... will never be cleaned, regardless of the selections").
The data format and implementation here are original to this project; no
competitor code or assets are used.

The store is a small JSON file. Like ``session.SessionStore`` it writes
atomically. A missing file means nothing was protected yet, so a first run
can proceed. An existing file that cannot be read or parsed is a safety
failure: cleanup stops rather than running without the user's protections,
the same fail-closed rule documented by Mole ("If the whitelist file cannot
be read, clean, purge, and optimize stop instead of running without it").
"""

import json
import os
import tempfile
from pathlib import Path
from typing import Any, List


class WhitelistError(Exception):
    """An existing exclusion list cannot be trusted; cleanup must not run."""


def normalize(path: Any) -> str:
    """Canonical, comparable form of a path (case-insensitive on Windows)."""
    raw = os.path.abspath(os.path.expanduser(str(path)))
    raw = os.path.normcase(raw)
    stripped = raw.rstrip(os.sep)
    return stripped or raw  # keep '/', 'C:\\' and other roots intact


class Whitelist:
    """Read and atomically write protected paths as JSON."""

    def __init__(self, path):
        self.path = Path(path)
        self._entries: List[str] = []
        self._loaded = False

    def load(self) -> List[str]:
        """Load the list, failing closed when an existing file is untrustworthy.

        A missing file is a fresh install with nothing protected. A file that
        exists but cannot be read or parsed must not be treated as empty:
        that would silently drop the user's protections and allow deletion.
        """
        try:
            with open(self.path, 'r', encoding='utf-8') as handle:
                data = json.load(handle)
        except FileNotFoundError:
            self._entries = []
        except (OSError, ValueError, UnicodeError) as exc:
            raise WhitelistError(
                f"Exclusion list at {self.path} cannot be read: {exc}"
            ) from exc
        else:
            if isinstance(data, dict):
                data = data.get('paths', [])
            if not isinstance(data, list):
                raise WhitelistError(
                    f"Exclusion list at {self.path} is malformed: expected a list of paths"
                )
            self._entries = [normalize(p) for p in data if isinstance(p, str)]
        self._loaded = True
        return list(self._entries)

    @property
    def entries(self) -> List[str]:
        if not self._loaded:
            self.load()
        return list(self._entries)

    def _save(self) -> None:
        parent = self.path.parent
        parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps({'paths': self.entries}, indent=2)
        tmp_name = None
        try:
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
        finally:
            if tmp_name is not None:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass

    def add(self, path: Any) -> List[str]:
        """Protect a path. Idempotent."""
        self.load()  # pick up changes made by another process
        entry = normalize(path)
        if entry not in self._entries:
            self._entries.append(entry)
            self._save()
        return self.entries

    def remove(self, path: Any) -> List[str]:
        """Stop protecting a path. Idempotent."""
        self.load()
        entry = normalize(path)
        self._entries = [e for e in self._entries if e != entry]
        self._save()
        return self.entries

    def is_excluded(self, path: Any) -> bool:
        """True when the path equals a listed file or sits under a listed folder."""
        target = normalize(path)
        for entry in self.entries:
            prefix = entry if entry.endswith(os.sep) else entry + os.sep
            if target == entry or target.startswith(prefix):
                return True
        return False
