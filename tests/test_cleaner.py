import os
import time
from pathlib import Path, PureWindowsPath

import pytest

import cleaner
from cleaner import EatUpCleaner, drive_root


@pytest.mark.parametrize("path, expected", [
    (r"C:\Users\bob\AppData\Local\Temp\x.dat", "Temporary"),
    (r"C:\Windows\Temp\setup.log", "Temporary"),
    (r"C:\Temp\stuff.bin", "Temporary"),
    (r"C:\Users\bob\Documents\report.tmp", "Temporary"),
    (r"C:\Users\bob\Documents\~$report.docx", "Temporary"),
    # Substring look-alikes must not be treated as temp
    (r"C:\Users\bob\Documents\Templates\letter.docx", "Documents"),
    (r"C:\Users\Tempest\Music\song.mp3", "Music"),
    (r"C:\dev\app\node_modules\tmp\lib\tmp.js", "Other"),
    (r"C:\Users\bob\Documents\backup.bak", "Other"),
    (r"C:\Windows\System32\kernel32.dll", "System"),
    (r"C:\Windows\System32\stray.tmp", "System"),
    (r"C:\Program Files\App\app.exe", "System"),
    (r"C:\$Recycle.Bin\S-1-5\$R123.tmp", "System"),
    (r"C:\Users\bob\Downloads\movie.mp4", "Downloads"),
    (r"C:\Users\bob\Videos\clip.mkv", "Videos"),
])
def test_classify_file(path, expected):
    assert EatUpCleaner._classify_file(PureWindowsPath(path)) == expected


def test_scan_drive_can_be_aborted(tmp_path, monkeypatch):
    (tmp_path / "a.txt").write_text("data")
    monkeypatch.setattr(EatUpCleaner, "_walk",
                        staticmethod(lambda root, depth, skip=(): iter([(str(tmp_path), [], ["a.txt"])])))
    c = EatUpCleaner()
    with pytest.raises(cleaner.ScanCancelled):
        c.scan_drive(str(tmp_path), should_abort=lambda: True)


def test_find_duplicates_can_be_aborted(tmp_path, monkeypatch):
    c = EatUpCleaner()
    c.scan_results = cleaner.ScanResult(0, 0, {}, [], [], [], 0, str(tmp_path), 0, 0)
    with pytest.raises(cleaner.ScanCancelled):
        c.find_duplicates(should_abort=lambda: True)


def test_drive_root():
    assert drive_root("C:") == "C:" + os.sep
    assert drive_root("/data") == "/data"


@pytest.fixture
def tree(tmp_path, monkeypatch):
    # pytest's tmp_path lives under /tmp (or AppData\Local\Temp on Windows),
    # which the scanner treats as temp. Neutralise both temp path rules so the
    # fixture files are classified by their own names/extensions.
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    old = time.time() - 3 * 86400

    def make(rel, content, mtime=old):
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
        os.utime(p, (mtime, mtime))
        return p

    make("docs/a.txt", b"same content")
    make("docs/copy/a.txt", b"same content", mtime=time.time())
    make("docs/b.txt", b"diff content")  # Same size, different content
    make("work/old.tmp", b"x" * 10)
    make("work/fresh.tmp", b"y" * 10, mtime=time.time())
    return tmp_path


def test_scan_finds_only_aged_temp_files(tree):
    c = EatUpCleaner()
    result = c.scan_drive(str(tree))
    assert [f.name for f in result.temp_files] == ["old.tmp"]
    assert result.files_scanned == 5
    assert result.cleanable_size == 10
    assert sum(result.categories.values()) == 3 * 12 + 2 * 10


def test_find_duplicates_keeps_oldest_first(tree):
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    groups = c.find_duplicates()
    assert len(groups) == 1
    assert [Path(f.path).relative_to(tree).as_posix() for f in groups[0]] == ["docs/a.txt", "docs/copy/a.txt"]
    assert c.duplicate_bytes() == 12


def test_unreadable_files_are_not_grouped(tree, monkeypatch):
    monkeypatch.setattr(EatUpCleaner, "_compute_file_hash", staticmethod(lambda *a: None))
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    assert c.find_duplicates() == []


def test_cleanup_recycles_and_never_removes_last_copy(tree, monkeypatch):
    recycled = []

    def fake_recycle(path):
        recycled.append(Path(path).relative_to(tree).as_posix())
        os.remove(path)

    monkeypatch.setattr(cleaner, "move_to_recycle_bin", fake_recycle)
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    c.find_duplicates()

    preview = c.smart_cleanup(dry_run=True)
    assert (preview.files_deleted, preview.freed_bytes) == (2, 22)
    assert recycled == []

    result = c.smart_cleanup()
    assert sorted(recycled) == ["docs/copy/a.txt", "work/old.tmp"]
    assert (result.files_deleted, result.freed_bytes, result.errors) == (2, 22, [])
    assert (tree / "docs/a.txt").exists()
    assert c.scan_results.temp_files == [] and c.scan_results.duplicates == []

    # Repeating the cleanup must not report phantom savings
    assert c.smart_cleanup().files_deleted == 0


def test_cleanup_skips_files_modified_since_scan(tree, monkeypatch):
    monkeypatch.setattr(cleaner, "move_to_recycle_bin", lambda p: pytest.fail("should not delete"))
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    (tree / "work/old.tmp").write_bytes(b"now in use, bigger")
    assert c.cleanup_temp_files().files_deleted == 0


def test_temp_duplicate_is_not_double_counted(tree):
    # Give the aged temp file the same content/size as a normal document.
    temp_copy = tree / "work" / "old.tmp"
    temp_copy.write_bytes(b"diff content")
    old = time.time() - 3 * 86400
    os.utime(temp_copy, (old, old))

    c = EatUpCleaner()
    c.scan_drive(str(tree))
    c.find_duplicates()
    assert len(c.scan_results.duplicates) == 1  # only docs/a.txt pair
    assert c.duplicate_bytes() == 12
    assert c.scan_results.cleanable_size == 24  # 12 temp + 12 duplicate, not 36


def test_duplicate_cleanup_skips_group_when_keeper_changed(tree, monkeypatch):
    def fake_recycle(path):
        os.remove(path)

    monkeypatch.setattr(cleaner, "move_to_recycle_bin", fake_recycle)
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    group = c.find_duplicates()[0]
    keeper = Path(group[0].path)
    keeper.write_bytes(b"changed!")  # same length, fresh mtime
    other = Path(group[1].path)

    result = c.cleanup_duplicates()
    assert result.files_deleted == 0
    assert other.exists()


def test_duplicate_cleanup_drops_group_when_keeper_disappears(tree, monkeypatch):
    monkeypatch.setattr(cleaner, "move_to_recycle_bin", lambda p: os.remove(p))
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    group = c.find_duplicates()[0]
    os.remove(group[0].path)
    other = Path(group[1].path)

    c.cleanup_duplicates()
    assert c.duplicate_bytes() == 0
    assert other.exists()


def test_report_does_not_block_on_cpu_sampling(tree, monkeypatch):
    intervals = []
    real_cpu_percent = cleaner.psutil.cpu_percent

    def recording_cpu_percent(interval=None):
        intervals.append(interval)
        return real_cpu_percent(interval=interval)

    monkeypatch.setattr(cleaner.psutil, "cpu_percent", recording_cpu_percent)
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    report = c.build_report()
    assert report is not None
    # interval=1 blocked for a second; None is the non-blocking sampler.
    assert intervals and all(interval is None for interval in intervals)


def test_cleanable_size_tracks_completed_cleanup(tree, monkeypatch):
    def fake_recycle(path):
        os.remove(path)

    monkeypatch.setattr(cleaner, "move_to_recycle_bin", fake_recycle)
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    c.find_duplicates()
    assert c.scan_results.cleanable_size == 22  # 10 bytes temp + 12 duplicate

    assert c.cleanup_temp_files().files_deleted == 1
    assert c.scan_results.cleanable_size == 12
    assert c.cleanup_duplicates().files_deleted == 1
    assert c.scan_results.cleanable_size == 0
    assert c.cleanup_temp_files().files_deleted == 0
    assert c.scan_results.cleanable_size == 0


def test_cleanup_skips_same_size_replacement(tree, monkeypatch):
    monkeypatch.setattr(cleaner, "move_to_recycle_bin", lambda p: pytest.fail("should not delete"))
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    target = tree / "work" / "old.tmp"
    target.write_bytes(b"y" * 10)  # same size, fresher mtime
    assert c.cleanup_temp_files().files_deleted == 0


def test_delete_errors_are_reported(tree, monkeypatch):
    def boom(path):
        raise PermissionError("locked")

    monkeypatch.setattr(cleaner, "move_to_recycle_bin", boom)
    c = EatUpCleaner()
    c.scan_drive(str(tree))
    result = c.cleanup_temp_files()
    assert result.files_deleted == 0 and len(result.errors) == 1
