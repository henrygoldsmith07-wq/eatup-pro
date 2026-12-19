"""Fail-closed exclusion list, proved with disposable files only.

The Recycle Bin is the recording-only adapter (EATUP_RECYCLE_LOG): it logs
intended actions and never touches a file, so no user data can be deleted.
"""

import json
import os
import time
from pathlib import Path

import pytest

import api_server
import cleaner
from data.analytics_db import AnalyticsDatabase
from whitelist import Whitelist, WhitelistError

MB = 1024 * 1024


def recorded(log):
    if not Path(log).exists():
        return []
    return [json.loads(line)["path"] for line in Path(log).read_text().splitlines() if line.strip()]


def make_fixture(root):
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
    temp = make("work/stale.tmp", b"t" * 4096, old)
    make("docs/notes.txt", b"keep me", old)
    return root, keeper, candidate, temp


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


def cli_setup(tmp_path, monkeypatch):
    drive, keeper, candidate, temp = make_fixture(tmp_path / "drive")
    session = tmp_path / "session.json"
    whitelist = tmp_path / "whitelist.json"
    log = tmp_path / "adapter.jsonl"
    run_cli(tmp_path, monkeypatch, session, whitelist, log, ["1", "2", "7"], drive)
    return drive, keeper, candidate, temp, session, whitelist, log


def exported_report(tmp_path):
    reports = sorted(tmp_path.glob("eatup_scan_*.json"))
    assert reports, "no exported report"
    return json.loads(reports[-1].read_text(encoding="utf-8"))


def test_corrupt_whitelist_blocks_cli_preview_and_cleanup(tmp_path, monkeypatch, capsys):
    drive, keeper, candidate, temp, session, whitelist, log = cli_setup(tmp_path, monkeypatch)
    whitelist.write_text('{"paths": [', encoding="utf-8")  # truncated JSON

    for _ in range(2):  # dry run and real cleanup
        capsys.readouterr()
        run_cli(tmp_path, monkeypatch, session, whitelist, log, ["9", "5", "6", "7"], drive)
        out = capsys.readouterr().out
        assert "Cleanup blocked" in out
        assert "No files were changed" in out
        assert recorded(log) == []
        assert candidate.exists() and temp.exists() and keeper.exists()

    report = exported_report(tmp_path)
    assert report.get("last_cleanup") is None
    assert report.get("cleanup_preview") is None


def test_missing_whitelist_still_allows_cleanup(tmp_path, monkeypatch):
    drive, keeper, candidate, temp, session, whitelist, log = cli_setup(tmp_path, monkeypatch)
    assert not whitelist.exists()  # fresh install: nothing protected yet

    run_cli(tmp_path, monkeypatch, session, whitelist, log, ["9", "5", "y", "6", "7"], drive)
    assert sorted(recorded(log)) == sorted([str(candidate), str(temp)])
    assert keeper.exists()


def test_load_fails_closed_on_corrupt_or_wrong_shape(tmp_path):
    path = tmp_path / "whitelist.json"
    path.write_text('{"paths": [', encoding="utf-8")
    with pytest.raises(WhitelistError):
        Whitelist(path).load()
    path.write_text('"not a list"', encoding="utf-8")
    with pytest.raises(WhitelistError):
        Whitelist(path).load()
    assert Whitelist(tmp_path / "absent.json").load() == []


@pytest.fixture
def api_client(tmp_path, monkeypatch):
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.setenv("EATUP_SESSION_PATH", str(tmp_path / "session.json"))
    blocked = tmp_path / "unreadable-whitelist"
    blocked.mkdir()  # a directory cannot be opened as the JSON list
    monkeypatch.setenv("EATUP_WHITELIST_PATH", str(blocked))
    log = tmp_path / "adapter.jsonl"
    monkeypatch.setenv("EATUP_RECYCLE_LOG", str(log))
    monkeypatch.delenv("EATUP_RECYCLE_FAIL_CONTAINS", raising=False)
    monkeypatch.setattr(api_server, "cleaner", None)
    monkeypatch.setattr(api_server, "db", AnalyticsDatabase(tmp_path / "test.db"))
    monkeypatch.setattr(api_server, "scan_jobs", {})
    monkeypatch.setattr(api_server, "latest_scan_id", None)
    monkeypatch.delenv("API_KEY", raising=False)

    root, keeper, candidate, temp = make_fixture(tmp_path / "drive")
    api_server.app.config["TESTING"] = True
    with api_server.app.test_client() as client:
        yield client, root, keeper, candidate, temp, log


def test_unreadable_whitelist_blocks_api_preview_and_run(api_client):
    client, root, keeper, candidate, temp, log = api_client
    scan_id = client.post("/api/v1/scan/start", json={"drive": str(root)}).get_json()["scan_id"]
    for _ in range(100):
        status = client.get(f"/api/v1/scan/status/{scan_id}").get_json()
        if status["status"] != "running":
            assert status["status"] == "complete", status
            break
        time.sleep(0.05)
    else:
        pytest.fail("scan did not finish")

    for endpoint in ("/api/v1/cleanup/preview", "/api/v1/cleanup/run"):
        response = client.post(endpoint, json={"type": "smart"})
        assert response.status_code == 409, (endpoint, response.get_json())
        assert "No files were changed" in response.get_json()["error"]

    assert recorded(log) == []
    assert candidate.exists() and temp.exists() and keeper.exists()
