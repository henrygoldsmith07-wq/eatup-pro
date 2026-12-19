"""Exclusion-list management through the REST API.

Every fixture uses disposable files and the recording-only EATUP_RECYCLE_LOG
adapter, so nothing here can delete user data. The adapter just records the
intended action as JSONL; files stay on disk.
"""

import json
import os
import time
from pathlib import Path

import pytest

import api_server
import cleaner
from data.analytics_db import AnalyticsDatabase
from whitelist import normalize


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(cleaner, "ROOT_TEMP_DIRS", set())
    monkeypatch.setattr(cleaner, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(cleaner, "DUPLICATE_MIN_BYTES", 1)
    monkeypatch.setenv("EATUP_SESSION_PATH", str(tmp_path / "session.json"))
    whitelist = tmp_path / "whitelist.json"
    monkeypatch.setenv("EATUP_WHITELIST_PATH", str(whitelist))
    log = tmp_path / "adapter.jsonl"
    monkeypatch.setenv("EATUP_RECYCLE_LOG", str(log))
    monkeypatch.delenv("EATUP_RECYCLE_FAIL_CONTAINS", raising=False)
    monkeypatch.setattr(api_server, "cleaner", None)
    monkeypatch.setattr(api_server, "db", AnalyticsDatabase(tmp_path / "test.db"))
    monkeypatch.setattr(api_server, "scan_jobs", {})
    monkeypatch.setattr(api_server, "preview_registry", {})
    monkeypatch.setattr(api_server, "latest_scan_id", None)
    monkeypatch.delenv("API_KEY", raising=False)
    api_server.app.config["TESTING"] = True

    root = tmp_path / "drive"
    root.mkdir()
    old = time.time() - 3 * 86400

    def make(rel, size):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * size)
        os.utime(path, (old, old))
        return path

    a = make("work/a.tmp", 2048)
    b = make("work/b.tmp", 4096)
    with api_server.app.test_client() as client:
        yield client, root, a, b, whitelist, log, make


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


def test_protecting_via_api_skips_the_path_in_preview_and_cleanup(env):
    client, root, a, b, whitelist, log, make = env
    scan(client, root)

    added = client.post("/api/v1/exclusions/add", json={"path": str(a)})
    assert added.status_code == 200
    assert added.get_json()["status"] == "protected"
    assert normalize(a) in client.get("/api/v1/exclusions").get_json()["paths"]

    preview = client.post("/api/v1/cleanup/preview", json={"type": "temp"})
    data = preview.get_json()
    assert {"path": str(a), "reason": "excluded"} in data["skips"]
    assert str(a) not in data["intended_actions"]
    assert recorded(log) == []  # a preview never calls the adapter

    run = client.post("/api/v1/cleanup/run", json={
        "type": "temp", "preview_id": data["preview_id"]})
    assert run.status_code == 200
    result = run.get_json()
    assert {"path": str(a), "reason": "excluded"} in result["skips"]
    assert str(b) in result["intended_actions"]
    assert recorded(log) == [str(b)]
    assert a.exists() and b.exists()  # recording adapter never removes a file


def test_unprotecting_restores_cleanup_for_that_path(env):
    client, root, a, b, whitelist, log, make = env
    scan(client, root)
    assert client.post("/api/v1/exclusions/add", json={"path": str(a)}).status_code == 200

    removed = client.post("/api/v1/exclusions/remove", json={"path": str(a)})
    assert removed.status_code == 200
    assert removed.get_json()["status"] == "unprotected"
    assert removed.get_json()["paths"] == []

    preview = client.post("/api/v1/cleanup/preview", json={"type": "temp"}).get_json()
    assert str(a) in preview["intended_actions"]
    run = client.post("/api/v1/cleanup/run", json={
        "type": "temp", "preview_id": preview["preview_id"]})
    assert run.status_code == 200
    assert sorted(recorded(log)) == sorted([str(a), str(b)])


def test_unreadable_exclusion_list_blocks_every_endpoint(env):
    client, root, a, b, whitelist, log, make = env
    scan(client, root)
    whitelist.write_text("{not json", encoding="utf-8")

    responses = (
        client.get("/api/v1/exclusions"),
        client.post("/api/v1/exclusions/add", json={"path": str(a)}),
        client.post("/api/v1/exclusions/remove", json={"path": str(a)}),
        client.post("/api/v1/cleanup/preview", json={"type": "temp"}),
        client.post("/api/v1/cleanup/run", json={"type": "temp"}),
    )
    for response in responses:
        assert response.status_code == 409
        assert "No files were changed" in response.get_json()["error"]
    assert recorded(log) == []
    assert a.exists() and b.exists()


def test_exclusion_writes_validate_the_path(env):
    client, root, a, b, whitelist, log, make = env
    for body in ({}, {"path": ""}, {"path": "   "}, {"path": 7}):
        response = client.post("/api/v1/exclusions/add", json=body)
        assert response.status_code == 400
        response = client.post("/api/v1/exclusions/remove", json=body)
        assert response.status_code == 400
    assert client.get("/api/v1/exclusions").get_json()["paths"] == []


def test_protecting_twice_is_idempotent_and_normalized(env):
    client, root, a, b, whitelist, log, make = env
    first = client.post("/api/v1/exclusions/add", json={"path": str(a)}).get_json()
    second = client.post("/api/v1/exclusions/add",
                         json={"path": str(a) + os.sep}).get_json()
    assert first["paths"] == second["paths"]
    assert len(second["paths"]) == 1


def test_exclusion_writes_require_the_api_key_for_non_local_hosts(env, monkeypatch):
    client, root, a, b, whitelist, log, make = env
    remote = {"REMOTE_ADDR": "8.8.8.8"}
    assert client.post("/api/v1/exclusions/add", json={"path": str(a)},
                       environ_base=remote).status_code == 403

    monkeypatch.setenv("API_KEY", "local-secret")
    assert client.post("/api/v1/exclusions/add", json={"path": str(a)},
                       environ_base=remote).status_code == 401
    authorized = client.post("/api/v1/exclusions/add", json={"path": str(a)},
                             headers={"X-API-Key": "local-secret"}, environ_base=remote)
    assert authorized.status_code == 200
