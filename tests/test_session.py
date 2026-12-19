import json

import pytest

import cleaner
from session import SessionStore, SessionError


def sample_scan(tmp_path):
    old = 3 * 86400
    p = tmp_path / "old.tmp"
    p.write_bytes(b"x" * 100)
    c = cleaner.EatUpCleaner()
    c.scan_results = cleaner.ScanResult(
        total_used=500, total_space=1000,
        categories={"Temporary": 100, "Documents": 400},
        large_files=[], duplicates=[],
        temp_files=[cleaner.FileInfo(str(p), 100, "old.tmp", "Temporary", 3, False, old)],
        cleanable_size=100, temp_cleanable_bytes=100,
    )
    return c


def test_session_round_trip(tmp_path):
    c = sample_scan(tmp_path)
    store = SessionStore(tmp_path / "session.json")
    store.save(c.scan_results)
    loaded = store.load()
    assert loaded.drive == c.scan_results.drive
    assert loaded.files_scanned == c.scan_results.files_scanned
    assert loaded.cleanable_size == 100
    assert [f.name for f in loaded.temp_files] == ["old.tmp"]
    assert loaded.temp_files[0].mtime == c.scan_results.temp_files[0].mtime


def test_session_without_scan_identity_still_loads(tmp_path):
    path = tmp_path / "session.json"
    store = SessionStore(path)
    store.save(sample_scan(tmp_path).scan_results)
    data = json.loads(path.read_text(encoding="utf-8"))
    data['scan'].pop('completed_at', None)
    data['scan'].pop('scan_id', None)
    path.write_text(json.dumps(data), encoding="utf-8")
    loaded = store.load()
    assert loaded.completed_at is None
    assert loaded.scan_id is None
    assert loaded.cleanable_size == 100


def test_missing_session_returns_none(tmp_path):
    assert SessionStore(tmp_path / "missing.json").load() is None


def test_corrupt_session_is_reported(tmp_path):
    path = tmp_path / "session.json"
    path.write_text("{not json", encoding="utf-8")
    with pytest.raises(SessionError):
        SessionStore(path).load()


def test_failed_save_keeps_previous_session_intact(tmp_path, monkeypatch):
    path = tmp_path / "session.json"
    store = SessionStore(path)
    c = sample_scan(tmp_path)
    store.save(c.scan_results)
    good = path.read_bytes()

    def boom(*args, **kwargs):
        raise OSError("disk full")

    monkeypatch.setattr("session.os.replace", boom)
    c.scan_results.cleanable_size = 999
    with pytest.raises(SessionError, match="could not save session"):
        store.save(c.scan_results)
    assert path.read_bytes() == good
    assert store.load().cleanable_size == 100

    monkeypatch.undo()
    store.save(c.scan_results)
    assert store.load().cleanable_size == 999
