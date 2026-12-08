"""Android app sign-in (Mobile Phase M1): tokens in the body, `Authorization: Bearer` access.

The web cookie flow is covered by test_auth.py and must keep passing unchanged.
"""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import PASSWORD, create_customer, join_as_staff, owner_with_business

MOBILE = "/api/v1/auth/mobile"


def mobile_login(client: TestClient, email: str, password: str = PASSWORD) -> dict[str, Any]:
    response = client.post(f"{MOBILE}/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    assert "set-cookie" not in response.headers  # the app never gets cookies
    data: dict[str, Any] = response.json()["data"]
    return data


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def app_client(make_client: Callable[[], TestClient]) -> TestClient:
    """A client with no cookies, like the Android app."""
    owner = make_client()
    owner_with_business(owner, "owner@example.com")
    return make_client()


def test_login_returns_tokens_and_bearer_access_works(app_client: TestClient) -> None:
    data = mobile_login(app_client, "owner@example.com")
    tokens = data["tokens"]
    assert tokens["token_type"] == "Bearer"
    assert data["session"]["organization"]["name"] == "Sharma Traders"

    assert app_client.get("/api/v1/auth/me").status_code == 401  # nothing ambient
    me = app_client.get("/api/v1/auth/me", headers=bearer(tokens["access_token"]))
    assert me.status_code == 200
    assert me.json()["data"]["user"]["email"] == "owner@example.com"
    dashboard = app_client.get("/api/v1/dashboard", headers=bearer(tokens["access_token"]))
    assert dashboard.status_code == 200


def test_wrong_password_is_refused(app_client: TestClient) -> None:
    response = app_client.post(
        f"{MOBILE}/login", json={"email": "owner@example.com", "password": "wrong-password"}
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"


@pytest.mark.parametrize(
    "header",
    ["Bearer not-a-jwt", "Basic abc", "Bearer ", "Token x"],
)
def test_malformed_authorization_is_refused(app_client: TestClient, header: str) -> None:
    assert app_client.get("/api/v1/auth/me", headers={"Authorization": header}).status_code == 401


def test_refresh_rotates_and_reuse_ends_the_session(app_client: TestClient) -> None:
    first = mobile_login(app_client, "owner@example.com")["tokens"]
    rotated = app_client.post(f"{MOBILE}/refresh", json={"refresh_token": first["refresh_token"]})
    assert rotated.status_code == 200
    second = rotated.json()["data"]["tokens"]
    assert second["refresh_token"] != first["refresh_token"]
    assert (
        app_client.get("/api/v1/auth/me", headers=bearer(second["access_token"])).status_code == 200
    )

    # The old refresh token is presented again: assume theft and end the whole family.
    reuse = app_client.post(f"{MOBILE}/refresh", json={"refresh_token": first["refresh_token"]})
    assert reuse.status_code == 401
    assert reuse.json()["error"]["code"] == "SESSION_EXPIRED"
    assert (
        app_client.get("/api/v1/auth/me", headers=bearer(second["access_token"])).status_code == 401
    )
    again = app_client.post(f"{MOBILE}/refresh", json={"refresh_token": second["refresh_token"]})
    assert again.status_code == 401


def test_logout_revokes_the_session(app_client: TestClient) -> None:
    tokens = mobile_login(app_client, "owner@example.com")["tokens"]
    response = app_client.post(
        f"{MOBILE}/logout",
        json={"refresh_token": tokens["refresh_token"]},
        headers=bearer(tokens["access_token"]),
    )
    assert response.status_code == 200
    assert (
        app_client.get("/api/v1/auth/me", headers=bearer(tokens["access_token"])).status_code == 401
    )
    refresh = app_client.post(f"{MOBILE}/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert refresh.status_code == 401
    # Logging out twice (e.g. retry on a bad network) is harmless.
    assert app_client.post(f"{MOBILE}/logout", json={}).status_code == 200


def test_app_and_web_sessions_are_independent(
    app_client: TestClient, make_client: Callable[[], TestClient]
) -> None:
    web = make_client()
    web.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": PASSWORD})
    tokens = mobile_login(app_client, "owner@example.com")["tokens"]
    app_client.post(f"{MOBILE}/logout", json={"refresh_token": tokens["refresh_token"]})
    assert web.get("/api/v1/auth/me").status_code == 200  # signing out of the app keeps the web


def test_bearer_requests_keep_tenant_isolation_and_switching_rules(
    make_client: Callable[[], TestClient],
) -> None:
    owner_a = make_client()
    owner_with_business(owner_a, "owner-a@example.com", "Business A")
    customer = create_customer(owner_a, name="A's Customer")
    owner_b = make_client()
    org_b = owner_with_business(owner_b, "owner-b@example.com", "Business B")

    app_b = make_client()
    token = mobile_login(app_b, "owner-b@example.com")["tokens"]["access_token"]
    headers = bearer(token)
    assert app_b.get(f"/api/v1/customers/{customer['id']}", headers=headers).status_code == 404
    assert app_b.get("/api/v1/customers", headers=headers).json()["pagination"]["total"] == 0

    # Switching uses the server-side session; a business you don't belong to is "not found".
    other = app_b.post(
        "/api/v1/auth/switch-organization",
        json={
            "organization_id": owner_a.get("/api/v1/auth/me").json()["data"]["organization"]["id"]
        },
        headers=headers,
    )
    assert other.status_code == 404
    mine = app_b.post(
        "/api/v1/auth/switch-organization", json={"organization_id": org_b["id"]}, headers=headers
    )
    assert mine.status_code == 200


def test_staff_permissions_apply_to_the_app(
    make_client: Callable[[], TestClient],
) -> None:
    owner = make_client()
    owner_with_business(owner, "owner@example.com")
    staff_web = make_client()
    join_as_staff(owner, staff_web, "staff@example.com")

    app = make_client()
    token = mobile_login(app, "staff@example.com")["tokens"]["access_token"]
    response = app.post(
        "/api/v1/products", json={"name": "Bulb", "price": "10"}, headers=bearer(token)
    )
    assert response.status_code == 403


def test_signup_from_the_app_returns_tokens_and_no_cookies(
    make_client: Callable[[], TestClient],
) -> None:
    app = make_client()
    response = app.post(
        f"{MOBILE}/signup",
        json={"full_name": "Meena Patil", "email": "Meena@Example.com", "password": PASSWORD},
    )
    assert response.status_code == 201, response.text
    assert "set-cookie" not in response.headers
    data = response.json()["data"]
    assert data["session"]["user"]["email"] == "meena@example.com"
    assert data["session"]["organization"] is None  # next step in the app: create a business
    assert data["tokens"]["refresh_token"]

    # The new person creates their business with the bearer token; it starts on a free trial.
    access = bearer(data["tokens"]["access_token"])
    created = app.post("/api/v1/organizations", json={"name": "Meena Stores"}, headers=access)
    assert created.status_code == 201, created.text
    me = app.get("/api/v1/auth/me", headers=access).json()["data"]
    assert me["organization"]["name"] == "Meena Stores"
    assert me["organization"]["subscription"]["status"] == "TRIALING"
    assert me["organization"]["subscription"]["trial_ends_at"]


def test_app_signup_applies_the_same_rules_as_the_web(
    make_client: Callable[[], TestClient],
) -> None:
    app = make_client()
    weak = app.post(
        f"{MOBILE}/signup",
        json={"full_name": "Meena Patil", "email": "m@example.com", "password": "12345678"},
    )
    assert weak.status_code == 422
    owner_with_business(make_client(), "owner@example.com")
    taken = app.post(
        f"{MOBILE}/signup",
        json={"full_name": "Someone", "email": "owner@example.com", "password": PASSWORD},
    )
    assert taken.status_code == 409
    assert taken.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"
