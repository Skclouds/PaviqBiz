import itertools

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.api.dependencies import get_client_info
from app.core.config import get_settings
from app.core.rate_limit import SlidingWindowLimiter
from app.services.context import ClientInfo
from tests.helpers import PASSWORD, signup


def test_limiter_blocks_and_forgets() -> None:
    limiter = SlidingWindowLimiter(max_attempts=2, window_seconds=60)
    assert not limiter.is_blocked("a")
    assert len(limiter) == 0  # asking doesn't create entries
    limiter.record_failure("a")
    limiter.record_failure("a")
    assert limiter.is_blocked("a")
    limiter.reset("a")
    assert not limiter.is_blocked("a")
    assert len(limiter) == 0


def test_expired_entries_are_dropped() -> None:
    limiter = SlidingWindowLimiter(max_attempts=2, window_seconds=0)
    limiter.record_failure("a")
    assert not limiter.is_blocked("a")  # window passed
    assert len(limiter) == 0


def test_account_is_protected_even_when_the_ip_changes(app: FastAPI, client: TestClient) -> None:
    signup(client, "victim@example.com")
    client.post("/api/v1/auth/logout")
    ips = (f"203.0.113.{n}" for n in itertools.count(1))

    def rotating_ip(request: Request) -> ClientInfo:
        return ClientInfo(ip_address=next(ips), user_agent="attacker")

    app.dependency_overrides[get_client_info] = rotating_ip
    attempts = get_settings().LOGIN_MAX_ATTEMPTS * 4
    bad = {"email": "victim@example.com", "password": "wrong-password-1"}
    statuses = [client.post("/api/v1/auth/login", json=bad).status_code for _ in range(attempts)]
    assert set(statuses) == {401}  # each IP is under the per-IP limit…
    assert client.post("/api/v1/auth/login", json=bad).status_code == 429  # …the account isn't
    # Even the right password waits until the window passes.
    good = {"email": "victim@example.com", "password": PASSWORD}
    assert client.post("/api/v1/auth/login", json=good).status_code == 429
