"""CLI-level proof that a reopened duplicate preview stays safe when files change.

All files are disposable fixtures. The Recycle Bin is an injected adapter that
only records intended actions (EATUP_RECYCLE_LOG) and never removes a file.
"""

import json
import os
import time
from pathlib import Path

import cleaner
from session import SessionStore

MB = 1024 * 1024


def fixture(root, candidates=3):
    root = Path(root)
    old = time.time() - 5 * 86400
    payload = b"A" * (MB + 64)

    def make(rel, content, mtime):
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
        os.utime(p, (mtime, mtime))
        return p

    keeper = make("docs/keeper.bin", payload, old)
    paths = [keeper]
    for i in range(candidates):
        name = f"docs/copies/candidate_{i}.bin"
        paths.append(make(name, payload, old + 60 + i))
    make("docs/notes.txt", b"do not touch", old)
    return root, paths


def run_cli(tmp_path, monkeypatch, session, recycle_log, answers, drive, fail_on=None):
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.setenv("EATUP_SESSION_PATH", str(session))
    monkeypatch.setenv("EATUP_RECYCLE_LOG", str(recycle_log))
    monkeypatch.delenv("EATUP_RECYCLE_FAIL_CONTAINS", raising=False)
    if fail_on:
        monkeypatch.setenv("EATUP_RECYCLE_FAIL_CONTAINS", fail_on)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("builtins.input", lambda prompt="": answers.pop(0))
    cleaner.main([str(drive)])


def save_duplicate_scan(tmp_path, monkeypatch, candidates=3):
    drive, paths = fixture(tmp_path / "drive", candidates=candidates)
    session = tmp_path / "session.json"
    log = tmp_path / "adapter.jsonl"
    run_cli(tmp_path, monkeypatch, session, log, ["1", "2", "7"], drive)
    assert len(SessionStore(session).load().duplicates) == 1
    return drive, paths, session, log


def recorded(log):
    if not Path(log).exists():
        return []
    return [json.loads(line)["path"] for line in Path(log).read_text().splitlines() if line.strip()]


def exported_report(tmp_path):
    reports = sorted(tmp_path.glob("eatup_scan_*.json"))
    assert reports, "no exported report"
    return json.loads(reports[-1].read_text(encoding="utf-8"))


def test_modified_candidate_skipped_eligible_acts_once(tmp_path, monkeypatch, capsys):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch)
    candidates = [str(p) for p in paths[1:]]
    for changed in candidates[1:]:  # leave only the first candidate eligible
        Path(changed).write_bytes(b"M" * (MB + 128))

    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "y", "6", "7"], drive)
    out = capsys.readouterr().out
    assert "Nothing to clean" not in out
    assert recorded(log) == [candidates[0]]  # eligible target passed exactly once
    report = exported_report(tmp_path)
    assert report["last_cleanup"]["intended_actions"] == [candidates[0]]
    for changed in candidates[1:]:
        assert {"path": changed, "reason": "candidate_modified"} in report["last_cleanup"]["skips"]

    capsys.readouterr()
    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "7"], drive)
    assert recorded(log) == [candidates[0]]  # no second call for the same target
    assert Path(candidates[0]).exists()  # adapter never removed anything


def test_replaced_candidate_at_same_path_is_skipped(tmp_path, monkeypatch):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch, candidates=1)
    keeper, candidate = paths
    saved = SessionStore(session).load().duplicates[0][1]
    assert saved.content_hash is not None
    os.remove(candidate)
    Path(candidate).write_bytes(b"R" * saved.size)
    os.utime(candidate, (saved.mtime, saved.mtime))  # same size and mtime

    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "6", "7"], drive)
    assert recorded(log) == []
    report = exported_report(tmp_path)
    assert {"path": str(candidate), "reason": "candidate_replaced"} in report["cleanup_preview"]["skips"]
    assert Path(candidate).exists() and Path(keeper).exists()


def test_changed_keeper_skips_whole_group(tmp_path, monkeypatch):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch, candidates=1)
    keeper, candidate = paths
    Path(keeper).write_bytes(b"K" * (MB + 64))

    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "6", "7"], drive)
    assert recorded(log) == []
    skips = exported_report(tmp_path)["cleanup_preview"]["skips"]
    assert {"path": str(candidate), "reason": "keeper_changed"} in skips
    assert Path(candidate).exists() and Path(keeper).exists()


def test_missing_keeper_skips_whole_group(tmp_path, monkeypatch):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch, candidates=1)
    keeper, candidate = paths
    os.remove(keeper)

    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "6", "7"], drive)
    assert recorded(log) == []
    skips = exported_report(tmp_path)["cleanup_preview"]["skips"]
    assert {"path": str(candidate), "reason": "keeper_missing"} in skips
    assert Path(candidate).exists()


def test_cancellation_calls_adapter_zero_times(tmp_path, monkeypatch):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch, candidates=1)
    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "n", "6", "7"], drive)
    assert recorded(log) == []
    report = exported_report(tmp_path)
    assert report["cleanup_preview"]["intended_actions"] == [str(paths[1])]
    assert report["last_cleanup"] is None


def test_itemised_preview_lists_actions_and_skips(tmp_path, monkeypatch, capsys):
    """BleachBit-style review: list candidates and reasons before confirmation."""
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch, candidates=2)
    eligible, modified = paths[1], paths[2]
    Path(modified).write_bytes(b"M" * (MB + 128))

    run_cli(tmp_path, monkeypatch, session, log, ["9", "5", "n", "6", "7"], drive)
    out = capsys.readouterr().out
    assert "Would act on:" in out and str(eligible) in out
    assert "Skipped (changed since scan or ambiguous):" in out
    assert str(modified) in out and "candidate_modified" in out
    assert recorded(log) == []


def test_report_distinguishes_actions_skips_and_failures(tmp_path, monkeypatch):
    drive, paths, session, log = save_duplicate_scan(tmp_path, monkeypatch)
    keeper, eligible, modified, failing = paths
    Path(modified).write_bytes(b"M" * (MB + 128))

    run_cli(tmp_path, monkeypatch, session, log,
            ["9", "5", "y", "6", "7"], drive, fail_on="candidate_2")
    assert recorded(log) == [str(eligible)]  # only the unchanged, non-failing target
    report = exported_report(tmp_path)
    cleanup = report["last_cleanup"]
    assert cleanup["intended_actions"] == [str(eligible)]
    assert {"path": str(modified), "reason": "candidate_modified"} in cleanup["skips"]
    assert any(f["path"] == str(failing) and "injected adapter failure" in f["error"]
               for f in cleanup["adapter_failures"])
    assert "cleanup_preview" in report and report["cleanup_preview"] is not None
    for path in (keeper, modified, failing, eligible):
        assert Path(path).exists()  # recording adapter never removed anything
