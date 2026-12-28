import base64
import json
from pathlib import Path

import api_server
from api.index import handler


class FakeRequest:
    def __init__(self, method="GET", url="http://localhost/api/v1/health", body=b"", headers=None):
        self.method = method
        self.url = url
        self.headers = headers or {}
        self._body = body

    def get_data(self):
        return self._body


def test_handler_routes_api_requests():
    response = handler(FakeRequest())
    assert response["statusCode"] == 200
    assert json.loads(response["body"])["status"] == "healthy"
    assert "Content-Security-Policy" in response["headers"]


def test_handler_preserves_query_strings():
    response = handler(FakeRequest(url="http://localhost/api/v1/analytics/trends?days=7"))
    assert response["statusCode"] == 200
    assert json.loads(response["body"])["days_analyzed"] == 7


def test_handler_accepts_the_deployment_host_on_vercel(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    response = handler(FakeRequest(
        url="https://eatup-pro-5kds.vercel.app/api/v1/health",
        headers={"Host": "eatup-pro-5kds.vercel.app"},
    ))
    assert response["statusCode"] == 200
    assert json.loads(response["body"])["status"] == "healthy"


def test_handler_requires_api_key_on_vercel(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("API_KEY", raising=False)
    response = handler(FakeRequest(
        method="POST",
        url="https://eatup-pro-5kds.vercel.app/api/v1/cleanup/run",
        body=b'{"type":"temp"}',
        headers={"Host": "eatup-pro-5kds.vercel.app", "Content-Type": "application/json"},
    ))
    assert response["statusCode"] == 403
    assert "API_KEY" in json.loads(response["body"])["error"]


def test_handler_rejects_wrong_api_key_on_vercel(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("API_KEY", "secret")
    response = handler(FakeRequest(
        method="POST",
        url="https://eatup-pro-5kds.vercel.app/api/v1/cleanup/run",
        body=b'{"type":"temp"}',
        headers={"Host": "eatup-pro-5kds.vercel.app", "Content-Type": "application/json",
                 "X-API-Key": "wrong"},
    ))
    assert response["statusCode"] == 401


def test_handler_accepts_api_key_on_vercel(monkeypatch, tmp_path):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("API_KEY", "secret")
    monkeypatch.setenv("EATUP_SESSION_PATH", str(tmp_path / "session.json"))
    monkeypatch.setattr(api_server, "cleaner", None)
    response = handler(FakeRequest(
        method="POST",
        url="https://eatup-pro-5kds.vercel.app/api/v1/cleanup/run",
        body=b'{"type":"temp"}',
        headers={"Host": "eatup-pro-5kds.vercel.app", "Content-Type": "application/json",
                 "X-API-Key": "secret"},
    ))
    assert response["statusCode"] == 400
    assert json.loads(response["body"])["error"] == "Run a scan before cleaning up"


def test_handler_keeps_text_responses_plain():
    response = handler(FakeRequest())
    assert "isBase64Encoded" not in response
    assert response["body"].startswith("{")


def test_handler_returns_binary_responses_as_base64():
    response = handler(FakeRequest(url="http://localhost/favicon.ico"))
    assert response["statusCode"] == 200
    assert response.get("isBase64Encoded") is True
    raw = base64.b64decode(response["body"])
    expected = (Path(__file__).resolve().parent.parent / "favicon.ico").read_bytes()
    assert raw == expected
    assert response["headers"].get("Content-Type") == "image/vnd.microsoft.icon"
