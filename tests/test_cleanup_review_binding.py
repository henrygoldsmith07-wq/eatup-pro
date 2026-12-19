"""Cleanup is bound to the exact set of files the user reviewed.

Every fixture below uses disposable files and the recording-only
EATUP_RECYCLE_LOG adapter, so nothing here deletes user data.
"""

import json
import os
import time
from pathlib import Path

import pytest

import api_server
import cleaner
from data.analytics_db import AnalyticsDatabase


@pytest.fixture
def env(tmp_path, monkeypatch):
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
    monkeypatch.setattr(api_server, "preview_registry", {})
    monkeypatch.setattr(api_server, "latest_scan_id", None)
    monkeypatch.delenv("API_KEY", raising=False)

    root = tmp_path / "drive"
    root.mkdir()
    old = time.time() - 3 * 86400

    def make(rel, size, mtime=None):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * size)
        stamp = old if mtime is None else mtime
        os.utime(path, (stamp, stamp))
        return path

    def make_content(rel, content, mtime):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        os.utime(path, (mtime, mtime))
        return path

    a = make("work/a.tmp", 2048)
    b = make("work/b.tmp", 4096)
    c = make("work/c.tmp", 8192)
    api_server.app.config["TESTING"] = True
    with api_server.app.test_client() as client:
        yield client, root, a, b, c, log, make, make_content, old, monkeypatch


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


def candidate_for(path):
    st = os.stat(path)
    return cleaner.FileInfo(path=str(path), size=st.st_size, name=path.name,
                            category='Temporary', age_days=3, mtime=st.st_mtime)


def test_run_only_deletes_reviewed_paths(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    scan(client, root)

    preview = client.post("/api/v1/cleanup/preview", json={"type": "temp"})
    assert preview.status_code == 200
    data = preview.get_json()
    token = data["preview_id"]
    assert token and set(data["intended_actions"]) == {str(a), str(b), str(c)}

    # A new scan (or a restored session) adds a candidate after the review.
    late = make("work/late.tmp", 16384)
    api_server.cleaner.scan_results.temp_files.append(candidate_for(late))

    run = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": token})
    assert run.status_code == 200
    result = run.get_json()
    assert result["files_deleted"] == 3
    assert set(result["intended_actions"]) == {str(a), str(b), str(c)}
    assert {"path": str(late), "reason": "not_in_preview"} in result["skips"]
    assert sorted(recorded(log)) == sorted([str(a), str(b), str(c)])
    for path in (a, b, c, late):
        assert path.exists()  # recording adapter never removes the file


def test_review_is_single_use(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    scan(client, root)
    token = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()["preview_id"]

    first = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": token})
    second = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": token})
    assert first.status_code == 200
    assert second.status_code == 409
    assert "already used" in second.get_json()["error"]
    assert len(recorded(log)) == 3  # no duplicate adapter calls on replay


def test_review_rejected_when_scan_changed(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    scan(client, root)
    token = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()["preview_id"]
    mp.setattr(api_server, "latest_scan_id", "another-scan")

    response = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": token})
    assert response.status_code == 409
    assert "scan changed" in response.get_json()["error"]
    assert "No files were changed" in response.get_json()["error"]
    assert recorded(log) == []
    assert a.exists()

    # The UI must start a fresh review after a change.
    fresh = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()["preview_id"]
    assert client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": fresh}).status_code == 200


def test_review_rejected_when_type_mismatch_or_unknown(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    scan(client, root)
    token = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()["preview_id"]

    mismatch = client.post("/api/v1/cleanup/run", json={"type": "large", "preview_id": token})
    unknown = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": "nope"})
    assert mismatch.status_code == 409 and "different category" in mismatch.get_json()["error"]
    assert unknown.status_code == 409 and "unknown" in unknown.get_json()["error"]
    assert recorded(log) == []
    assert a.exists()


def test_review_expires(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    scan(client, root)
    token = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()["preview_id"]
    api_server.preview_registry[token]["created_at"] -= api_server.PREVIEW_TTL_SECONDS + 1

    response = client.post("/api/v1/cleanup/run", json={"type": "temp", "preview_id": token})
    assert response.status_code == 409
    assert "expired" in response.get_json()["error"]
    assert recorded(log) == []
    assert a.exists()


def test_smart_cleanup_binds_duplicates_too(env):
    client, root, a, b, c, log, make, make_content, old, mp = env
    keeper = make_content("docs/keeper.bin", b"KEEP" * 300, old)
    copy = make_content("docs/copies/copy.bin", b"KEEP" * 300, old + 60)
    scan(client, root)

    preview = client.post("/api/v1/cleanup/preview", json={"type": "smart"})
    token = preview.get_json()["preview_id"]
    assert str(copy) in preview.get_json()["intended_actions"]

    # A duplicate group created after the review must not be acted on.
    keeper2 = make_content("docs/keeper2.bin", b"LATE" * 400, old)
    copy2 = make_content("docs/copies/copy2.bin", b"LATE" * 400, old + 60)
    api_server.cleaner.scan_results.duplicates.append([
        candidate_for(keeper2), candidate_for(copy2)
    ])

    run = client.post("/api/v1/cleanup/run", json={"type": "smart", "preview_id": token})
    assert run.status_code == 200
    result = run.get_json()
    assert {"path": str(copy2), "reason": "not_in_preview"} in result["skips"]
    assert str(copy) in result["intended_actions"]
    assert str(copy2) not in recorded(log)
    assert copy2.exists() and keeper2.exists()
