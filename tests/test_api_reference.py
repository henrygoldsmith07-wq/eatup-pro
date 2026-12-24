import re
from pathlib import Path

import api_server

DOC = Path(__file__).resolve().parents[1] / "docs" / "API_REFERENCE.md"


def _normalize(rule: str) -> str:
    rule = re.sub(r"<[^>]+>", "{}", rule)
    rule = re.sub(r"\{[^}]+\}", "{}", rule)
    return rule.rstrip("/") or "/"


def _documented_endpoints():
    text = DOC.read_text(encoding="utf-8")
    endpoints = set()
    for method, path in re.findall(
        r"^(GET|POST|PUT|PATCH|DELETE)\s+(/api/v1/[^\s?]+)", text, re.M
    ):
        endpoints.add((method, _normalize(path)))
    return text, endpoints


def _actual_endpoints():
    endpoints = set()
    for rule in api_server.app.url_map.iter_rules():
        if not rule.rule.startswith("/api/v1/"):
            continue
        for method in rule.methods - {"HEAD", "OPTIONS"}:
            endpoints.add((method, _normalize(rule.rule)))
    return endpoints


def test_api_reference_documents_every_real_endpoint():
    _, documented = _documented_endpoints()
    actual = _actual_endpoints()
    assert documented == actual


def test_api_reference_uses_the_real_auth_header():
    text, _ = _documented_endpoints()
    assert "X-API-Key" in text
    assert "Authorization: Bearer" not in text


def test_api_reference_does_not_advertise_unimplemented_endpoints():
    text, _ = _documented_endpoints()
    for path in (
        "/api/v1/games",
        "/api/v1/quantum",
        "/api/v1/blockchain",
        "/api/v1/edge",
        "/api/v1/webhooks",
        "/api/v1/user/stats",
        "/api/v1/ai/recommendations",
        "/api/v1/ai/train",
        "/api/v1/analytics/forecast",
    ):
        assert path not in text


def test_api_reference_health_example_matches_response():
    body = api_server.app.test_client().get("/api/v1/health").get_json()
    text, _ = _documented_endpoints()
    for key in body:
        assert f'"{key}"' in text
