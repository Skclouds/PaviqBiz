import uuid

from fastapi.testclient import TestClient

from app.core.permissions import Permission, Role, has_permission
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    hash_token,
    verify_password,
)


def test_password_hash_roundtrip() -> None:
    hashed = hash_password("Correct-horse-1")
    assert verify_password("Correct-horse-1", hashed)
    assert not verify_password("wrong", hashed)
    assert not verify_password("anything", None)
    assert not verify_password("anything", "not-a-hash")


def test_access_token_roundtrip() -> None:
    user_id, session_id = uuid.uuid4(), uuid.uuid4()
    token, _ = create_access_token(user_id=user_id, session_id=session_id)
    claims = decode_access_token(token)
    assert claims is not None
    assert (claims.user_id, claims.session_id) == (user_id, session_id)
    assert decode_access_token(token + "x") is None


def test_refresh_token_hash_is_stable_and_not_the_token() -> None:
    assert hash_token("abc") == hash_token("abc")
    assert hash_token("abc") != "abc"


def test_role_permissions() -> None:
    assert has_permission(Role.OWNER, Permission.MEMBERS_MANAGE)
    assert has_permission(Role.STAFF, Permission.MEMBERS_VIEW)
    assert not has_permission(Role.STAFF, Permission.MEMBERS_MANAGE)
    assert not has_permission(Role.STAFF, Permission.ORGANIZATION_UPDATE)


def test_sliding_window_limiter() -> None:
    limiter = SlidingWindowLimiter(max_attempts=2, window_seconds=60)
    assert not limiter.is_blocked("k")
    limiter.record_failure("k")
    limiter.record_failure("k")
    assert limiter.is_blocked("k")
    assert not limiter.is_blocked("other")
    limiter.reset("k")
    assert not limiter.is_blocked("k")


def test_cross_site_post_is_rejected(client: TestClient) -> None:
    response = client.post("/api/v1/auth/logout", headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ORIGIN_NOT_ALLOWED"


def test_allowed_origin_and_safe_methods_pass(client: TestClient) -> None:
    assert (
        client.post("/api/v1/auth/logout", headers={"Origin": "http://localhost:3000"}).status_code
        == 200
    )
    assert client.get("/health", headers={"Origin": "https://evil.example"}).status_code == 200
