"""End-to-end checks of the documented cleanup journey through the CLI entry point."""

import os
import shutil
import time
from pathlib import Path

import cleaner
from session import SessionStore


def build_fixture(root):
    old = time.time() - 3 * 86400
    root = Path(root)

    def make(rel, content, mtime=old):
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
        os.utime(p, (mtime, mtime))
        return p

    make("work/old.tmp", b"x" * 4096)
    make("work/old2.temp", b"y" * 2048)
    make("work/fresh.tmp", b"z" * 1024, mtime=time.time())
    dup = b"D" * (1024 * 1024 + 64)
    make("docs/report.bin", dup)
    make("docs/copies/report-backup.bin", dup, mtime=time.time())
    make("docs/notes.txt", b"important notes")
    make("videos/clip.mkv", b"v" * 512)
    (root / "empty").mkdir(exist_ok=True)
    return root


def cli(tmp_path, monkeypatch, session_path, answers, *argv):
    """Run cleaner.main() as the normal entry point with scripted keyboard input."""
    trash = tmp_path / "trash"
    trash.mkdir(exist_ok=True)

    def fake_recycle(path):
        shutil.move(str(path), str(trash / Path(path).name))

    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.setattr(cleaner, "move_to_recycle_bin", fake_recycle)
    monkeypatch.setenv("EATUP_SESSION_PATH", str(session_path))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("builtins.input", lambda prompt="": answers.pop(0))
    cleaner.main(list(argv))


def test_full_journey_then_reload(tmp_path, monkeypatch, capsys):
    drive = build_fixture(tmp_path / "drive")
    session = tmp_path / "session.json"
    answers = ["1", "2", "5", "y", "6", "7"]
    cli(tmp_path, monkeypatch, session, answers, str(drive))
    out = capsys.readouterr().out
    assert "Scan complete" in out
    assert "Found 1 duplicate groups" in out
    assert "Total Freed" in out
    assert "Report saved to" in out

    # Only the aged temp files and the newer duplicate were removed.
    assert not (drive / "work/old.tmp").exists()
    assert not (drive / "work/old2.temp").exists()
    assert not (drive / "docs/copies/report-backup.bin").exists()
    for survivor in ("work/fresh.tmp", "docs/report.bin", "docs/notes.txt", "videos/clip.mkv"):
        assert (drive / survivor).exists(), survivor

    # A fresh process restores the same session via the normal entry point.
    restored = SessionStore(session).load()
    assert restored is not None
    assert restored.files_scanned == 7
    assert restored.cleanable_size == 0
    capsys.readouterr()
    cli(tmp_path, monkeypatch, session, ["7"], str(drive))
    assert "Resumed saved session: 7 files" in capsys.readouterr().out


def test_empty_state(tmp_path, monkeypatch, capsys):
    empty = tmp_path / "empty_drive"
    empty.mkdir()
    session = tmp_path / "empty-session.json"
    cli(tmp_path, monkeypatch, session, ["1", "2", "5", "7"], str(empty))
    out = capsys.readouterr().out
    assert "Found 0 files" in out
    assert "Nothing to clean up." in out
    restored = SessionStore(session).load()
    assert restored.files_scanned == 0
    assert restored.cleanable_size == 0


def test_changed_entry_is_not_deleted(tmp_path, monkeypatch, capsys):
    drive = build_fixture(tmp_path / "drive")
    session = tmp_path / "session.json"
    cli(tmp_path, monkeypatch, session, ["1", "7"], str(drive))
    capsys.readouterr()

    # Edit an entry after it was scanned: same size, fresh mtime, different content.
    changed = drive / "work/old.tmp"
    changed.write_bytes(b"w" * 4096)

    cli(tmp_path, monkeypatch, session, ["9", "3", "y", "7"], str(drive))
    out = capsys.readouterr().out
    assert "Session reloaded" in out
    assert changed.exists()
    assert changed.read_bytes() == b"w" * 4096
    assert not (drive / "work/old2.temp").exists()


def test_failed_save_is_recovered(tmp_path, monkeypatch, capsys):
    drive = build_fixture(tmp_path / "drive")
    session = tmp_path / "session.json"
    cli(tmp_path, monkeypatch, session, ["1", "7"], str(drive))
    good = session.read_bytes()
    capsys.readouterr()

    # A transient storage failure must not corrupt the saved session or stop the UI.
    monkeypatch.setattr("session.os.replace", lambda *a, **k: (_ for _ in ()).throw(OSError("locked")))
    cli(tmp_path, monkeypatch, session, ["1", "7"], str(drive))
    out = capsys.readouterr().out
    assert "could not save session" in out, out
    assert "keeping results in memory only" in out
    assert session.read_bytes() == good
    monkeypatch.undo()

    capsys.readouterr()
    cli(tmp_path, monkeypatch, session, ["8", "9", "7"], str(drive))
    out = capsys.readouterr().out
    assert "Session saved to" in out
    assert "Session reloaded" in out
    assert SessionStore(session).load() is not None
