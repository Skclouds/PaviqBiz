import logging

import pytest
from fastapi.testclient import TestClient

from tests.helpers import owner_with_business

STRICT = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
}


def assert_strict(headers: object) -> None:
    for name, value in STRICT.items():
        assert headers[name] == value, name  # type: ignore[index]


def test_every_api_response_is_locked_down(client: TestClient) -> None:
    for response in (
        client.get("/health"),
        client.get("/api/v1/auth/me"),  # 401
        client.get("/api/v1/does-not-exist"),  # 404
        # Rejected by the origin check before reaching any route.
        client.post("/api/v1/auth/logout", headers={"Origin": "https://evil.example"}),
    ):
        assert_strict(response.headers)
        assert response.headers["cache-control"] == "no-store"


def test_cors_preflight_also_gets_headers(client: TestClient) -> None:
    response = client.options(
        "/api/v1/auth/login",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 200
    assert_strict(response.headers)


def test_swagger_docs_keep_browser_defaults(client: TestClient) -> None:
    response = client.get("/docs")
    assert response.status_code == 200
    assert "content-security-policy" not in response.headers


def test_access_log_names_user_and_business_by_id_only(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    owner_with_business(client, "owner@example.com")
    with caplog.at_level(logging.INFO, logger="app.access"):
        client.get("/api/v1/auth/me")
    line = next(r for r in caplog.records if getattr(r, "path", "") == "/api/v1/auth/me")
    assert len(getattr(line, "user_id", "")) == 36
    assert len(getattr(line, "organization_id", "")) == 36
    assert "owner@example.com" not in caplog.text
