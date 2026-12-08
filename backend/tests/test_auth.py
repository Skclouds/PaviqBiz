from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.activity_log import ActivityLog
from app.models.user import User
from tests.helpers import PASSWORD, login, me, signup

ME = "/api/v1/auth/me"


def test_signup_creates_user_and_sets_httponly_cookies(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "  Priya   Sharma ", "email": "Priya@Example.com", "password": PASSWORD},
    )

    assert response.status_code == 201
    data = response.json()["data"]
    assert data["user"]["email"] == "priya@example.com"
    assert data["user"]["full_name"] == "Priya Sharma"
    assert data["organization"] is None
    assert data["memberships"] == []
    assert "password" not in response.text and "password_hash" not in response.text

    set_cookie = response.headers.get_list("set-cookie")
    for name in ("pb_access", "pb_refresh", "pb_session"):
        cookie = next(c for c in set_cookie if c.startswith(f"{name}="))
        assert "HttpOnly" in cookie
        assert "SameSite=lax" in cookie
    assert any("pb_refresh=" in c and "Path=/api/v1/auth" in c for c in set_cookie)


def test_password_is_stored_as_argon2_hash(client: TestClient, db_session: Session) -> None:
    signup(client, "hash@example.com")
    user = db_session.scalar(select(User).where(User.email == "hash@example.com"))
    assert user is not None
    assert user.password_hash.startswith("$argon2id$")
    assert PASSWORD not in user.password_hash


def test_signup_rejects_duplicate_email_case_insensitively(client: TestClient) -> None:
    signup(client, "dup@example.com")
    response = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Someone", "email": "DUP@example.com", "password": PASSWORD},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"


def test_signup_validates_password_strength(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Weak", "email": "weak@example.com", "password": "password"},
    )
    assert response.status_code == 422
    fields = [d["field"] for d in response.json()["error"]["details"]]
    assert fields == ["password"]


def test_me_requires_authentication(client: TestClient) -> None:
    response = client.get(ME)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_login_success_and_failures_use_same_message(
    make_client: Callable[[], TestClient],
) -> None:
    signup(make_client(), "login@example.com")
    browser = make_client()

    wrong_password = browser.post(
        "/api/v1/auth/login", json={"email": "login@example.com", "password": "Wrong-pass1"}
    )
    unknown_email = browser.post(
        "/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Wrong-pass1"}
    )
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()
    assert wrong_password.json()["error"]["code"] == "INVALID_CREDENTIALS"

    data = login(browser, "LOGIN@example.com")
    assert data["user"]["email"] == "login@example.com"
    assert me(browser)["user"]["email"] == "login@example.com"


def test_login_is_rate_limited(make_client: Callable[[], TestClient]) -> None:
    signup(make_client(), "limited@example.com")
    browser = make_client()
    for _ in range(5):
        response = browser.post(
            "/api/v1/auth/login", json={"email": "limited@example.com", "password": "Wrong-pass1"}
        )
        assert response.status_code == 401

    blocked = browser.post(
        "/api/v1/auth/login", json={"email": "limited@example.com", "password": PASSWORD}
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "TOO_MANY_REQUESTS"


def test_refresh_rotates_tokens(client: TestClient) -> None:
    signup(client, "rotate@example.com")
    old_refresh = client.cookies.get("pb_refresh")

    response = client.post("/api/v1/auth/refresh")

    assert response.status_code == 200
    new_refresh = client.cookies.get("pb_refresh")
    assert new_refresh and new_refresh != old_refresh
    assert me(client)["user"]["email"] == "rotate@example.com"


def test_reused_refresh_token_revokes_the_whole_session(
    make_client: Callable[[], TestClient],
) -> None:
    client = make_client()
    signup(client, "replay@example.com")
    stolen = client.cookies.get("pb_refresh")
    assert client.post("/api/v1/auth/refresh").status_code == 200  # legitimate rotation

    # Attacker replays the old refresh token.
    attacker_browser = make_client()
    attacker_browser.cookies.set("pb_refresh", stolen or "", path="/api/v1/auth")
    attacker = attacker_browser.post("/api/v1/auth/refresh")
    assert attacker.status_code == 401
    assert attacker.json()["error"]["code"] == "SESSION_EXPIRED"

    # The legitimate user's newer session was revoked too.
    assert client.post("/api/v1/auth/refresh").status_code == 401
    assert client.get(ME).status_code == 401


def test_logout_revokes_session_even_if_access_token_is_replayed(client: TestClient) -> None:
    signup(client, "logout@example.com")
    access = client.cookies.get("pb_access")

    response = client.post("/api/v1/auth/logout")
    assert response.status_code == 200
    assert client.get(ME).status_code == 401

    client.cookies.set("pb_access", access or "")
    assert client.get(ME).status_code == 401


def test_forged_or_expired_access_tokens_are_rejected(client: TestClient) -> None:
    signup(client, "forge@example.com")
    claims = jwt.decode(client.cookies.get("pb_access") or "", options={"verify_signature": False})

    forged = jwt.encode(claims, "an-attacker-chosen-secret-of-32-bytes!", algorithm="HS256")
    expired_claims = {**claims, "exp": datetime.now(UTC) - timedelta(minutes=1)}
    expired = jwt.encode(expired_claims, get_settings().SECRET_KEY, algorithm="HS256")
    unsigned = jwt.encode(claims, key="", algorithm="none")

    for token in (forged, expired, unsigned, "garbage"):
        client.cookies.set("pb_access", token)
        assert client.get(ME).status_code == 401


def test_auth_events_are_audited(client: TestClient, db_session: Session) -> None:
    signup(client, "audit@example.com")
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "audit@example.com", "password": "Nope-123"})
    login(client, "audit@example.com")

    actions = db_session.scalars(select(ActivityLog.action).order_by(ActivityLog.created_at)).all()
    assert {"user.signed_up", "user.logged_out", "user.login_failed", "user.logged_in"} <= set(
        actions
    )
    details = db_session.scalars(select(ActivityLog.details)).all()
    assert all(PASSWORD not in str(d) for d in details)


def test_language_preference(client: TestClient) -> None:
    """Phase 18: the app language is saved on the account (chosen at signup, changed later)."""
    response = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Asha Patil",
            "email": "asha@example.com",
            "password": "Sup3r-secret",
            "locale": "mr",
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["data"]["user"]["locale"] == "mr"

    changed = client.patch("/api/v1/auth/me/preferences", json={"locale": "hi"})
    assert changed.status_code == 200
    assert changed.json()["data"]["user"]["locale"] == "hi"
    assert client.get("/api/v1/auth/me").json()["data"]["user"]["locale"] == "hi"
    assert client.patch("/api/v1/auth/me/preferences", json={"locale": "fr"}).status_code == 422


def test_language_defaults_to_english(client: TestClient) -> None:
    data = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Ravi Kumar", "email": "ravi@example.com", "password": "Sup3r-secret"},
    ).json()["data"]
    assert data["user"]["locale"] == "en"


def test_preferences_need_a_session(client: TestClient) -> None:
    assert client.patch("/api/v1/auth/me/preferences", json={"locale": "hi"}).status_code == 401


def test_signup_is_rate_limited_per_ip(client: TestClient) -> None:
    for n in range(10):
        signup(client, f"person{n}@example.com")
    response = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "One Too Many", "email": "extra@example.com", "password": PASSWORD},
    )
    assert response.status_code == 429
