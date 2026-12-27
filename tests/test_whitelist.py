"""CLI-level proof of the exclusion list (BleachBit-style whitelist).

Everything under test is a disposable fixture. The Recycle Bin is the
recording-only adapter (EATUP_RECYCLE_LOG): it logs intended actions and never
touches a file, so these checks can never delete user data.
"""

import json
import os
import time
from pathlib import Path

import cleaner
from whitelist import Whitelist, normalize

MB = 1024 * 1024


def fixture(root, with_vault=False):
    old = time.time() - 5 * 86400
    payload = b"A" * (MB + 64)
    root = Path(root)

    def make(rel, content, mtime):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        os.utime(path, (mtime, mtime))
        return path

    keeper = make("docs/keeper.bin", payload, old)
    candidate = make("docs/copies/candidate.bin", payload, old + 60)
    temp = make("work/old.tmp", b"t" * 4096, old)
    make("docs/notes.txt", b"do not touch", old)
    vault_temp = make("vault/secret.tmp", b"s" * 2048, old) if with_vault else None
    return root, keeper, candidate, temp, vault_temp


def run_cli(tmp_path, monkeypatch, session, whitelist_file, log, answers, drive):
    monkeypatch.setenv("EATUP_SESSION_PATH", str(session))
    monkeypatch.setenv("EATUP_WHITELIST_PATH", str(whitelist_file))
    monkeypatch.setenv("EATUP_RECYCLE_LOG", str(log))
    monkeypatch.delenv("EATUP_RECYCLE_FAIL_CONTAINS", raising=False)
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("builtins.input", lambda prompt="": answers.pop(0))
    cleaner.main([str(drive)])


def setup(tmp_path, monkeypatch, with_vault=False):
    drive, keeper, candidate, temp, vault_temp = fixture(
        tmp_path / "drive", with_vault=with_vault)
    session = tmp_path / "session.json"
    whitelist_file = tmp_path / "whitelist.json"
    log = tmp_path / "adapter.jsonl"
    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["1", "2", "7"], drive)
    return drive, keeper, candidate, temp, vault_temp, session, whitelist_file, log


def recorded(log):
    if not Path(log).exists():
        return []
    return [json.loads(line)["path"] for line in Path(log).read_text().splitlines() if line.strip()]


def exported_report(tmp_path):
    reports = sorted(tmp_path.glob("eatup_scan_*.json"))
    assert reports, "no exported report"
    return json.loads(reports[-1].read_text(encoding="utf-8"))


def test_protected_duplicate_is_skipped_in_preview_and_cleanup(tmp_path, monkeypatch, capsys):
    drive, keeper, candidate, temp, _, session, whitelist_file, log = setup(tmp_path, monkeypatch)

    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["10", str(candidate), "12", "7"], drive)
    out = capsys.readouterr().out
    assert f"Protected: {candidate}" in out
    assert f"• {normalize(candidate)}" in out
    assert Whitelist(whitelist_file).is_excluded(candidate)

    capsys.readouterr()
    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["9", "5", "n", "6", "7"], drive)
    out = capsys.readouterr().out
    assert "Protected (on the exclusion list):" in out
    assert str(candidate) in out
    preview = exported_report(tmp_path)["cleanup_preview"]
    assert {"path": str(candidate), "reason": "excluded"} in preview["skips"]
    assert recorded(log) == [], "a protected path must not reach the adapter in preview"

    capsys.readouterr()
    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["9", "5", "y", "6", "7"], drive)
    assert str(candidate) not in recorded(log)
    cleanup = exported_report(tmp_path)["last_cleanup"]
    assert {"path": str(candidate), "reason": "excluded"} in cleanup["skips"]
    assert Path(candidate).exists() and Path(keeper).exists()


def test_protected_folder_covers_descendants_and_leaves_others(tmp_path, monkeypatch):
    drive, keeper, candidate, temp, vault_temp, session, whitelist_file, log = setup(
        tmp_path, monkeypatch, with_vault=True)

    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["10", str(drive / "vault"), "7"], drive)
    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["9", "5", "y", "6", "7"], drive)

    assert str(vault_temp) not in recorded(log)
    assert recorded(log).count(str(temp)) == 1  # non-protected temp still acts once
    cleanup = exported_report(tmp_path)["last_cleanup"]
    assert {"path": str(vault_temp), "reason": "excluded"} in cleanup["skips"]
    assert Path(vault_temp).exists() and Path(temp).exists()


def test_unprotected_duplicate_still_acts_once(tmp_path, monkeypatch):
    drive, keeper, candidate, temp, _, session, whitelist_file, log = setup(tmp_path, monkeypatch)

    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["10", str(temp), "9", "5", "y", "6", "7"], drive)

    assert recorded(log).count(str(candidate)) == 1
    assert str(temp) not in recorded(log)
    cleanup = exported_report(tmp_path)["last_cleanup"]
    assert cleanup["intended_actions"] == [str(candidate)]
    assert {"path": str(temp), "reason": "excluded"} in cleanup["skips"]
    assert Path(candidate).exists()  # adapter records, never deletes


def test_unprotect_restores_cleanup(tmp_path, monkeypatch):
    drive, keeper, candidate, temp, _, session, whitelist_file, log = setup(tmp_path, monkeypatch)

    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["10", str(candidate), "11", str(candidate), "12", "7"], drive)
    assert Whitelist(whitelist_file).entries == []

    run_cli(tmp_path, monkeypatch, session, whitelist_file, log,
            ["9", "5", "y", "6", "7"], drive)
    assert recorded(log).count(str(candidate)) == 1
    assert Path(candidate).exists()


def test_normalize_follows_platform_case_rules(tmp_path):
    folder = tmp_path / "Protected"
    other_case = tmp_path / "protected"
    if os.path.normcase("A") == "a":
        assert normalize(folder) == normalize(other_case)
    else:
        assert normalize(folder) != normalize(other_case)


def test_whitelist_normalizes_and_survives_a_new_store(tmp_path):
    path = tmp_path / "nested" / "whitelist.json"
    store = Whitelist(path)
    folder = tmp_path / "Protected"
    inside = folder / "File.TMP"

    store.add(folder)
    store.add(folder)  # idempotent
    assert len(store.entries) == 1
    assert Whitelist(path).is_excluded(inside)
    assert Whitelist(path).is_excluded(folder)
    assert not Whitelist(path).is_excluded(tmp_path / "unrelated.txt")

    if os.path.normcase("A") == "a":
        # Windows paths are case-insensitive, so a different-case removal matches.
        Whitelist(path).remove(tmp_path / "protected")
        assert Whitelist(path).entries == []
    else:
        # Non-Windows platforms: normalize() keeps case distinct (macOS default filesystems are case-insensitive, but normcase is a no-op there).
        Whitelist(path).remove(tmp_path / "protected")
        assert Whitelist(path).entries == [normalize(folder)]
        assert Whitelist(path).is_excluded(inside)
        Whitelist(path).remove(folder)
        assert Whitelist(path).entries == []
    assert not Whitelist(path).is_excluded(inside)
