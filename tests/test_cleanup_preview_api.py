"""API-level proof of the itemised cleanup preview used by the web UI."""

import json
import os
import time
from pathlib import Path

import pytest

import api_server
import cleaner
from data.analytics_db import AnalyticsDatabase

MB = 1024 * 1024


@pytest.fixture
def app_client(tmp_path, monkeypatch):
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.setenv("EATUP_SESSION_PATH", str(tmp_path / "session.json"))
    monkeypatch.setenv("EATUP_WHITELIST_PATH", str(tmp_path / "whitelist.json"))
    log = tmp_path / "adapter.jsonl"
    monkeypatch.setenv("EATUP_RECYCLE_LOG", str(log))
    monkeypatch.delenv("EATUP_RECYCLE_FAIL_CONTAINS", raising=False)
    monkeypatch.setattr(api_server, "cleaner", None)
    monkeypatch.setattr(api_server, "db", AnalyticsDatabase(tmp_path / "test.db"))
    monkeypatch.setattr(api_server, "scan_jobs", {})
    monkeypatch.setattr(api_server, "latest_scan_id", None)
    monkeypatch.delenv("API_KEY", raising=False)

    root = tmp_path / "drive"
    root.mkdir()
    old = time.time() - 3 * 86400
    payload = b"A" * (MB + 64)

    def make(rel, content, mtime=old):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        os.utime(path, (mtime, mtime))
        return path

    keeper = make("docs/keeper.bin", payload)
    candidate = make("docs/copies/candidate.bin", payload, old + 60)
    temp = make("work/stale.tmp", b"x" * 2048)
    make("docs/notes.txt", b"keep me")
    api_server.app.config["TESTING"] = True
    with api_server.app.test_client() as client:
        yield client, root, keeper, candidate, temp, log


def scan(client, root):
    scan_id = client.post("/api/v1/scan/start", json={"drive": str(root)}).get_json()["scan_id"]
    for _ in range(100):
        status = client.get(f"/api/v1/scan/status/{scan_id}").get_json()
        if status["status"] != "running":
            assert status["status"] == "complete", status
            return scan_id
        time.sleep(0.05)
    pytest.fail("scan did not finish")


def recorded(log):
    if not Path(log).exists():
        return []
    return [json.loads(line)["path"] for line in Path(log).read_text().splitlines() if line.strip()]


def test_preview_is_itemised_and_does_not_delete(app_client):
    client, root, keeper, candidate, temp, log = app_client
    scan(client, root)

    preview = client.post("/api/v1/cleanup/preview", json={"type": "smart"})
    assert preview.status_code == 200
    data = preview.get_json()
    assert data["status"] == "preview"
    assert data["files_deleted"] == 2
    assert set(data["intended_actions"]) == {str(candidate), str(temp)}
    assert data["skips"] == [] and data["adapter_failures"] == []
    assert recorded(log) == []  # dry run never reaches the adapter
    assert (root / "work/stale.tmp").exists() and candidate.exists()

    run = client.post("/api/v1/cleanup/run", json={"type": "smart"})
    assert run.status_code == 200
    assert set(run.get_json()["intended_actions"]) == {str(candidate), str(temp)}
    assert sorted(recorded(log)) == sorted([str(candidate), str(temp)])
    assert keeper.exists() and (root / "docs/notes.txt").exists()


def test_preview_reports_skip_and_adapter_failure(app_client, monkeypatch):
    client, root, keeper, candidate, temp, log = app_client
    scan(client, root)
    Path(candidate).write_bytes(b"M" * (MB + 128))  # changed after the scan
    monkeypatch.setenv("EATUP_RECYCLE_FAIL_CONTAINS", "stale.tmp")

    preview = client.post("/api/v1/cleanup/preview", json={"type": "smart"}).get_json()
    assert {"path": str(candidate), "reason": "candidate_modified"} in preview["skips"]
    assert preview["intended_actions"] == [str(temp)]

    run = client.post("/api/v1/cleanup/run", json={"type": "smart"}).get_json()
    assert run["intended_actions"] == []
    assert any(f["path"] == str(temp) and "injected adapter failure" in f["error"]
               for f in run["adapter_failures"])
    assert recorded(log) == []
    assert temp.exists() and candidate.exists()


def test_preview_requires_scan_and_valid_type(app_client):
    client, root, keeper, candidate, temp, log = app_client
    assert client.post("/api/v1/cleanup/preview", json={"type": "smart"}).status_code == 400
    scan(client, root)
    assert client.post("/api/v1/cleanup/preview", json={"type": "bogus"}).status_code == 400
    assert client.post("/api/v1/cleanup/preview", data="type=smart",
                       content_type="text/plain").status_code == 415
