from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.mail.backends import memory_backend
from app.models.account_token import AccountToken
from app.models.base import utc_now
from app.models.email_message import EmailMessage
from tests.helpers import PASSWORD, emails_to, link_token, login, signup

AUTH = "/api/v1/auth"
NEW_PASSWORD = "N3w-and-better"


def me(client: TestClient) -> dict[str, object]:
    response = client.get(f"{AUTH}/me")
    assert response.status_code == 200, response.text
    data: dict[str, object] = response.json()["data"]
    return data


def error_code(response: object) -> str:
    code: str = response.json()["error"]["code"]  # type: ignore[attr-defined]
    return code


# ---- email confirmation -------------------------------------------------------------------


def test_signup_sends_a_confirmation_link(client: TestClient, db_session: Session) -> None:
    response = client.post(
        f"{AUTH}/signup",
        json={"full_name": "Priya Sharma", "email": "Priya@Example.com", "password": PASSWORD},
    )
    assert response.status_code == 201
    assert response.json()["message"] == (
        "Account created. We've sent a confirmation link to priya@example.com."
    )
    assert response.json()["data"]["user"]["email_verified"] is False

    [email] = emails_to("priya@example.com")
    assert email.subject == "Confirm your email for PaviqBiz"
    assert "Hi Priya," in email.text
    assert "http://localhost:3000/verify-email#token=" in email.text
    assert "48 hours" in email.text

    # Only the hash is stored; the email log has no body.
    token = link_token("priya@example.com", "verify_email")
    hashes = db_session.scalars(select(AccountToken.token_hash)).all()
    assert token not in hashes and len(hashes[0]) == 64
    log = db_session.scalars(select(EmailMessage)).one()
    assert (log.template, log.status, log.to_email) == ("verify_email", "SENT", "priya@example.com")


def test_confirming_the_email(client: TestClient) -> None:
    signup(client, "priya@example.com")
    token = link_token("priya@example.com", "verify_email")

    other_device = TestClient(client.app)  # the link works without being signed in
    response = other_device.post(f"{AUTH}/verify-email", json={"token": token})
    assert (response.status_code, response.json()["message"]) == (
        200,
        "Thanks, your email is confirmed.",
    )
    assert me(client)["user"]["email_verified"] is True  # type: ignore[index]

    again = other_device.post(f"{AUTH}/verify-email", json={"token": token})
    assert (again.status_code, error_code(again)) == (400, "LINK_USED")
    bogus = other_device.post(f"{AUTH}/verify-email", json={"token": "x" * 43})
    assert error_code(bogus) == "LINK_INVALID"


def test_expired_links_say_so(client: TestClient, db_session: Session) -> None:
    signup(client, "priya@example.com")
    token = link_token("priya@example.com", "verify_email")
    db_session.execute(update(AccountToken).values(expires_at=utc_now() - timedelta(minutes=1)))
    response = client.post(f"{AUTH}/verify-email", json={"token": token})
    assert (error_code(response), response.json()["error"]["message"]) == (
        "LINK_EXPIRED",
        "This link has expired. Ask for a new one.",
    )


def test_resending_replaces_the_link(client: TestClient) -> None:
    signup(client, "priya@example.com")
    first = link_token("priya@example.com", "verify_email")
    response = client.post(f"{AUTH}/verify-email/resend")
    assert response.json()["message"] == "We've sent a new confirmation link to priya@example.com."
    second = link_token("priya@example.com", "verify_email")
    assert first != second
    assert error_code(client.post(f"{AUTH}/verify-email", json={"token": first})) == "LINK_INVALID"
    assert client.post(f"{AUTH}/verify-email", json={"token": second}).status_code == 200

    done = client.post(f"{AUTH}/verify-email/resend")
    assert done.json()["message"] == "Your email is already confirmed."
    assert len(emails_to("priya@example.com")) == 2  # nothing sent the third time


def test_resend_is_rate_limited(client: TestClient) -> None:
    signup(client, "priya@example.com")
    statuses = [client.post(f"{AUTH}/verify-email/resend").status_code for _ in range(4)]
    assert statuses == [200, 200, 200, 429]


def test_signup_still_works_when_email_fails(client: TestClient, db_session: Session) -> None:
    memory_backend.fail_next = 2  # both the send and its retry would fail at a real provider
    response = client.post(
        f"{AUTH}/signup",
        json={"full_name": "Priya Sharma", "email": "priya@example.com", "password": PASSWORD},
    )
    assert response.status_code == 201
    assert "couldn't send the confirmation email" in response.json()["message"]
    log = db_session.scalars(select(EmailMessage)).one()
    assert (log.status, log.error) == ("FAILED", "Email server unavailable (simulated)")

    # Resend reports a failure honestly too.
    memory_backend.fail_next = 1
    failed = client.post(f"{AUTH}/verify-email/resend")
    assert (failed.status_code, error_code(failed)) == (400, "EMAIL_NOT_SENT")
    assert client.post(f"{AUTH}/verify-email/resend").status_code == 200


# ---- forgotten password ---------------------------------------------------------------------


def test_forgot_password_never_reveals_who_has_an_account(client: TestClient) -> None:
    signup(client, "priya@example.com")
    known = client.post(f"{AUTH}/password/forgot", json={"email": "priya@example.com"})
    unknown = client.post(f"{AUTH}/password/forgot", json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json()["message"].replace("priya", "X") == unknown.json()["message"].replace(
        "nobody", "X"
    )
    assert [e.template for e in emails_to("priya@example.com")] == [
        "verify_email",
        "reset_password",
    ]
    assert emails_to("nobody@example.com") == []


def test_reset_password(make_client: Callable[[], TestClient]) -> None:
    laptop, phone, stranger = make_client(), make_client(), make_client()
    signup(laptop, "priya@example.com")
    login(phone, "priya@example.com")
    stranger.post(f"{AUTH}/password/forgot", json={"email": "priya@example.com"})
    token = link_token("priya@example.com", "reset_password")
    assert "works for 60 minutes" in emails_to("priya@example.com")[-1].text

    weak = stranger.post(f"{AUTH}/password/reset", json={"token": token, "password": "12345678"})
    assert weak.status_code == 422  # same rules as signup
    done = stranger.post(f"{AUTH}/password/reset", json={"token": token, "password": NEW_PASSWORD})
    assert done.status_code == 200
    assert (
        done.json()["message"] == "Your password has been changed. Log in with your new password."
    )

    # Everyone holding the old password is signed out, everywhere.
    assert laptop.get(f"{AUTH}/me").status_code == 401
    assert phone.get(f"{AUTH}/me").status_code == 401
    bad = stranger.post(f"{AUTH}/login", json={"email": "priya@example.com", "password": PASSWORD})
    assert bad.status_code == 401
    session = login(stranger, "priya@example.com", NEW_PASSWORD)
    assert session["user"]["email_verified"] is True  # the link proved the inbox
    assert emails_to("priya@example.com")[-1].template == "password_changed"

    reused = stranger.post(
        f"{AUTH}/password/reset", json={"token": token, "password": "An0ther-one"}
    )
    assert error_code(reused) == "LINK_USED"


def test_forgot_password_is_rate_limited_per_email(client: TestClient) -> None:
    signup(client, "priya@example.com")
    statuses = [
        client.post(f"{AUTH}/password/forgot", json={"email": "priya@example.com"}).status_code
        for _ in range(4)
    ]
    assert statuses == [202, 202, 202, 429]


def test_only_the_newest_reset_link_works(client: TestClient) -> None:
    signup(client, "priya@example.com")
    client.post(f"{AUTH}/password/forgot", json={"email": "priya@example.com"})
    old = link_token("priya@example.com", "reset_password")
    client.post(f"{AUTH}/password/forgot", json={"email": "priya@example.com"})
    response = client.post(f"{AUTH}/password/reset", json={"token": old, "password": NEW_PASSWORD})
    assert error_code(response) == "LINK_INVALID"


# ---- change password ------------------------------------------------------------------------


def test_change_password(make_client: Callable[[], TestClient]) -> None:
    laptop, phone = make_client(), make_client()
    signup(laptop, "priya@example.com")
    login(phone, "priya@example.com")

    wrong = laptop.post(
        f"{AUTH}/password/change",
        json={"current_password": "nope-123", "new_password": NEW_PASSWORD},
    )
    assert wrong.status_code == 422  # a field error, never 401 (that means "signed out")
    assert wrong.json()["error"]["details"] == [
        {"field": "current_password", "message": "Your current password isn't correct"}
    ]
    same = laptop.post(
        f"{AUTH}/password/change", json={"current_password": PASSWORD, "new_password": PASSWORD}
    )
    assert same.status_code == 422

    ok = laptop.post(
        f"{AUTH}/password/change", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )
    assert ok.json()["message"] == "Password changed. You've been signed out on your other devices."
    assert laptop.get(f"{AUTH}/me").status_code == 200  # this browser stays signed in
    assert phone.get(f"{AUTH}/me").status_code == 401  # other devices are signed out
    assert emails_to("priya@example.com")[-1].template == "password_changed"


def test_wrong_current_password_is_rate_limited(client: TestClient) -> None:
    signup(client, "priya@example.com")
    body = {"current_password": "wrong-pass-1", "new_password": NEW_PASSWORD}
    statuses = [client.post(f"{AUTH}/password/change", json=body).status_code for _ in range(6)]
    assert statuses == [422] * 5 + [429]


@pytest.mark.parametrize("path", ["/verify-email", "/password/reset"])
def test_tokens_are_validated_before_lookup(client: TestClient, path: str) -> None:
    response = client.post(f"{AUTH}{path}", json={"token": "short", "password": NEW_PASSWORD})
    assert response.status_code == 422
