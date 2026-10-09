from collections.abc import Callable
from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.mail.backends import memory_backend
from app.models.account_token import AccountToken
from app.models.base import utc_now
from tests.helpers import (
    PASSWORD,
    emails_to,
    join_as_staff,
    link_token,
    login,
    owner_with_business,
    signup,
    verify_email,
)

INVITES = "/api/v1/organizations/current/invitations"
PUBLIC = "/api/v1/invitations"


def invite(client: TestClient, email: str, role: str = "STAFF") -> dict[str, Any]:
    response = client.post(INVITES, json={"email": email, "role": role})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def verified_owner(client: TestClient, email: str = "boss@example.com") -> TestClient:
    owner_with_business(client, email)
    verify_email(client, email)
    return client


def code(response: Any) -> str:
    value: str = response.json()["error"]["code"]
    return value


def test_owner_must_confirm_their_email_before_inviting(client: TestClient) -> None:
    owner_with_business(client, "boss@example.com")
    response = client.post(INVITES, json={"email": "anil@example.com"})
    assert (response.status_code, code(response)) == (403, "EMAIL_NOT_VERIFIED")
    assert emails_to("anil@example.com") == []


def test_inviting_a_new_person(make_client: Callable[[], TestClient]) -> None:
    owner = verified_owner(make_client())
    response = owner.post(INVITES, json={"email": "Anil@Example.com"})
    assert response.status_code == 201
    assert response.json()["message"] == "Invitation sent to anil@example.com."
    invitation = response.json()["data"]
    assert (invitation["email"], invitation["role"], invitation["status"]) == (
        "anil@example.com",
        "STAFF",
        "PENDING",
    )
    assert (invitation["email_status"], invitation["invited_by_name"]) == ("SENT", "Test User")

    [email] = emails_to("anil@example.com")
    assert email.subject == "Test User invited you to Sharma Traders on PaviqBiz"
    assert "as a team member" in email.text and "works for 7 days" in email.text
    token = link_token("anil@example.com", "invitation")

    anil = make_client()
    preview = anil.post(f"{PUBLIC}/preview", json={"token": token}).json()["data"]
    assert preview["organization_name"] == "Sharma Traders"
    assert (preview["email"], preview["account_exists"]) == ("anil@example.com", False)

    missing = anil.post(f"{PUBLIC}/accept", json={"token": token})
    assert (missing.status_code, code(missing)) == (409, "ACCOUNT_DETAILS_REQUIRED")
    weak = anil.post(
        f"{PUBLIC}/accept", json={"token": token, "full_name": "Anil", "password": "abcdefgh"}
    )
    assert weak.status_code == 422

    joined = anil.post(
        f"{PUBLIC}/accept",
        json={"token": token, "full_name": "Anil Kumar", "password": PASSWORD},
    )
    assert (joined.status_code, joined.json()["message"]) == (200, "Welcome to Sharma Traders!")
    session = joined.json()["data"]
    assert session["user"]["email"] == "anil@example.com"
    assert session["user"]["email_verified"] is True  # the emailed link proved the address
    assert (session["organization"]["name"], session["organization"]["role"]) == (
        "Sharma Traders",
        "STAFF",
    )
    assert anil.get("/api/v1/customers").status_code == 200  # signed in and working

    members = owner.get("/api/v1/organizations/current/members").json()["data"]
    assert {m["email"] for m in members} == {"boss@example.com", "anil@example.com"}
    assert owner.get(INVITES).json()["data"] == []  # accepted: no longer pending
    reused = make_client().post(f"{PUBLIC}/preview", json={"token": token})
    assert code(reused) == "LINK_USED"


def test_existing_users_log_in_then_accept(make_client: Callable[[], TestClient]) -> None:
    owner = verified_owner(make_client())
    anil = make_client()
    owner_with_business(anil, "anil@example.com", business="Anil Repairs")
    anil.post("/api/v1/auth/logout")
    invite(owner, "anil@example.com", role="OWNER")
    token = link_token("anil@example.com", "invitation")

    preview = anil.post(f"{PUBLIC}/preview", json={"token": token}).json()["data"]
    assert (preview["account_exists"], preview["role"]) == (True, "OWNER")
    signed_out = anil.post(f"{PUBLIC}/accept", json={"token": token})
    assert (signed_out.status_code, code(signed_out)) == (409, "ACCOUNT_EXISTS")

    login(anil, "anil@example.com")
    joined = anil.post(f"{PUBLIC}/accept", json={"token": token}).json()["data"]
    # They now switch between both businesses, and land in the one they just joined.
    assert joined["organization"]["name"] == "Sharma Traders"
    assert {m["organization_name"] for m in joined["memberships"]} == {
        "Sharma Traders",
        "Anil Repairs",
    }


def test_invitation_is_for_one_email_only(make_client: Callable[[], TestClient]) -> None:
    owner = verified_owner(make_client())
    invite(owner, "anil@example.com")
    token = link_token("anil@example.com", "invitation")
    someone_else = make_client()
    signup(someone_else, "ravi@example.com")
    response = someone_else.post(f"{PUBLIC}/accept", json={"token": token})
    assert (response.status_code, code(response)) == (403, "INVITATION_EMAIL_MISMATCH")
    assert "sent to anil@example.com" in response.json()["error"]["message"]


def test_inviting_again_replaces_the_link_and_role(client: TestClient) -> None:
    verified_owner(client)
    first = invite(client, "anil@example.com")
    old = link_token("anil@example.com", "invitation")
    second = invite(client, "anil@example.com", role="OWNER")
    assert second["id"] == first["id"] and second["role"] == "OWNER"
    assert len(client.get(INVITES).json()["data"]) == 1
    assert code(client.post(f"{PUBLIC}/preview", json={"token": old})) == "LINK_INVALID"


def test_resend_and_revoke(client: TestClient, db_session: Session) -> None:
    verified_owner(client)
    invitation = invite(client, "anil@example.com")
    # A week later the invitation has expired, but can be sent again.
    db_session.execute(update(AccountToken).values(expires_at=utc_now() - timedelta(hours=1)))
    assert client.get(INVITES).json()["data"][0]["status"] == "EXPIRED"
    old = link_token("anil@example.com", "invitation")
    assert code(client.post(f"{PUBLIC}/preview", json={"token": old})) == "LINK_EXPIRED"

    resent = client.post(f"{INVITES}/{invitation['id']}/resend")
    assert resent.json()["data"]["status"] == "PENDING"
    new = link_token("anil@example.com", "invitation")
    assert client.post(f"{PUBLIC}/preview", json={"token": new}).status_code == 200

    revoked = client.delete(f"{INVITES}/{invitation['id']}")
    assert revoked.json()["message"] == "Invitation cancelled. The link no longer works."
    assert code(client.post(f"{PUBLIC}/preview", json={"token": new})) == "LINK_INVALID"
    assert client.get(INVITES).json()["data"] == []
    assert client.delete(f"{INVITES}/{invitation['id']}").status_code == 404


def test_cannot_invite_an_existing_member(make_client: Callable[[], TestClient]) -> None:
    owner = verified_owner(make_client())
    join_as_staff(owner, make_client(), "anil@example.com")
    response = owner.post(INVITES, json={"email": "anil@example.com"})
    assert (response.status_code, code(response)) == (409, "ALREADY_A_MEMBER")


def test_failed_invitation_email_is_reported_honestly(client: TestClient) -> None:
    verified_owner(client)
    memory_backend.fail_next = 1
    response = client.post(INVITES, json={"email": "anil@example.com"})
    assert response.status_code == 201  # the invitation is saved…
    assert response.json()["data"]["email_status"] == "FAILED"  # …but not claimed as sent
    assert "couldn't email anil@example.com" in response.json()["message"]
    resent = client.post(f"{INVITES}/{response.json()['data']['id']}/resend")
    assert resent.json()["data"]["email_status"] == "SENT"
    assert resent.json()["message"] == "Invitation sent to anil@example.com."


def test_staff_cannot_invite(make_client: Callable[[], TestClient]) -> None:
    owner = verified_owner(make_client())
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    assert staff.post(INVITES, json={"email": "x@example.com"}).status_code == 403
    assert staff.get(INVITES).status_code == 403
