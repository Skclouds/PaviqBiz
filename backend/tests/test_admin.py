"""Phase 19: the platform admin console is separate from business roles, audited, and never
exposes a business's customers, sales or money."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.cli import grant, list_admins, revoke
from app.core.platform import PlatformRole
from app.models.auth_session import AuthSession
from app.models.base import utc_now
from app.models.platform import PlatformAuditLog
from tests.helpers import create_customer, me, owner_with_business, signup, verify_email

ADMIN = "/api/v1/admin"


def make_admin(
    make_client: Callable[[], TestClient], db: Session, email: str, role: PlatformRole
) -> TestClient:
    client = make_client()
    signup(client, email)
    verify_email(client, email)
    grant(db, email, role)
    return client


@pytest.fixture
def business(make_client: Callable[[], TestClient]) -> tuple[TestClient, dict[str, Any]]:
    owner = make_client()
    org = owner_with_business(owner, "owner@example.com", "Ganesh Kirana")
    create_customer(owner, name="Secret Customer Name", phone="+919876543210")
    return owner, org


@pytest.fixture
def admin(make_client: Callable[[], TestClient], db_session: Session) -> TestClient:
    return make_admin(make_client, db_session, "staff@paviqlabs.com", PlatformRole.ADMIN)


@pytest.fixture
def support(make_client: Callable[[], TestClient], db_session: Session) -> TestClient:
    return make_admin(make_client, db_session, "help@paviqlabs.com", PlatformRole.SUPPORT)


def test_business_owners_cannot_find_the_console(
    business: tuple[TestClient, dict[str, Any]],
) -> None:
    owner, org = business
    for path in ("/overview", "/businesses", f"/businesses/{org['id']}", "/plans", "/audit"):
        response = owner.get(ADMIN + path)
        assert response.status_code == 404, path
    response = owner.post(f"{ADMIN}/businesses/{org['id']}/suspend", json={"reason": "self-serve"})
    assert response.status_code == 404
    assert me(owner)["platform_role"] is None and me(owner)["platform_permissions"] == []


def test_signed_out_visitors_get_401(client: TestClient) -> None:
    assert client.get(f"{ADMIN}/businesses").status_code == 401


def test_grant_needs_an_existing_confirmed_account(
    make_client: Callable[[], TestClient], db_session: Session
) -> None:
    with pytest.raises(SystemExit, match="No PaviqBiz account"):
        grant(db_session, "nobody@example.com", PlatformRole.ADMIN)
    signup(make_client(), "new@paviqlabs.com")
    with pytest.raises(SystemExit, match="hasn't confirmed"):
        grant(db_session, "new@paviqlabs.com", PlatformRole.ADMIN)


def test_session_shows_platform_role(admin: TestClient, db_session: Session) -> None:
    session = me(admin)
    assert session["platform_role"] == "ADMIN"
    assert "platform:plans:manage" in session["platform_permissions"]
    assert session["organization"] is None  # staff don't need a business of their own
    assert "staff@paviqlabs.com\tADMIN" in list_admins(db_session)


def test_revoking_removes_access_at_once(admin: TestClient, db_session: Session) -> None:
    assert admin.get(f"{ADMIN}/overview").status_code == 200
    revoke(db_session, "staff@paviqlabs.com")
    assert admin.get(f"{ADMIN}/overview").status_code == 404
    actions = [a.action for a in db_session.scalars(select(PlatformAuditLog))]
    assert actions == ["platform_admin.granted", "platform_admin.revoked"]


def test_old_sign_in_must_be_renewed(admin: TestClient, db_session: Session) -> None:
    db_session.execute(update(AuthSession).values(created_at=utc_now() - timedelta(hours=13)))
    db_session.commit()
    response = admin.get(f"{ADMIN}/overview")
    assert response.status_code == 403 and response.json()["error"]["code"] == "REAUTH_REQUIRED"


def test_admin_sees_business_and_plan_but_no_business_data(
    admin: TestClient, business: tuple[TestClient, dict[str, Any]]
) -> None:
    _, org = business
    rows = admin.get(f"{ADMIN}/businesses", params={"search": "ganesh"}).json()
    assert rows["pagination"]["total"] == 1
    row = rows["data"][0]
    assert row["owner_email"] == "owner@example.com" and row["status"] == "TRIALING"
    assert row["members"] == 1 and row["plan_code"] == "GROWTH"
    assert (
        admin.get(f"{ADMIN}/businesses", params={"search": "nothing-like-this"}).json()["data"]
        == []
    )

    detail = admin.get(f"{ADMIN}/businesses/{org['id']}")
    assert detail.status_code == 200
    assert "Secret Customer Name" not in detail.text  # customers are not platform data
    data = detail.json()["data"]
    assert data["owners"][0]["email"] == "owner@example.com"
    assert data["usage"]["members"] == 1 and data["subscription"]["status"] == "TRIALING"

    overview = admin.get(f"{ADMIN}/overview").json()["data"]
    assert overview["businesses"] == 1 and overview["trialing"] == 1
    # The admin can't use business endpoints: they aren't a member of any business.
    assert admin.get("/api/v1/customers").status_code == 403


def test_support_can_look_but_not_change(
    support: TestClient, business: tuple[TestClient, dict[str, Any]]
) -> None:
    _, org = business
    assert support.get(f"{ADMIN}/businesses/{org['id']}").status_code == 200
    assert support.get(f"{ADMIN}/audit").status_code == 200
    for path, body in (
        (f"/businesses/{org['id']}/extend-trial", {"days": 7, "note": "asked nicely"}),
        (f"/businesses/{org['id']}/suspend", {"reason": "testing"}),
        (f"/businesses/{org['id']}/payments",
         {"plan_code": "GROWTH", "cycle": "MONTHLY", "amount": "0", "note": "gift"}),
    ):  # fmt: skip
        response = support.post(ADMIN + path, json=body)
        assert response.status_code == 403, path


def test_extend_trial_is_audited_and_shown_to_the_owner(
    admin: TestClient, business: tuple[TestClient, dict[str, Any]], db_session: Session
) -> None:
    owner, org = business
    before = me(owner)["organization"]["subscription"]["trial_ends_at"]
    response = admin.post(
        f"{ADMIN}/businesses/{org['id']}/extend-trial",
        json={"days": 7, "note": "Owner was travelling"},
    )
    assert response.status_code == 200, response.text
    after = me(owner)["organization"]["subscription"]["trial_ends_at"]
    assert after > before
    entry = db_session.scalars(
        select(PlatformAuditLog).where(PlatformAuditLog.action == "subscription.trial_extended")
    ).one()
    assert entry.organization_id is not None and entry.details
    assert entry.details["note"] == "Owner was travelling"
    activity = owner.get("/api/v1/organizations/current/activity").json()["data"]
    assert activity[0]["action"] == "subscription.trial_extended"
    assert activity[0]["actor_name"] is None  # shown as PaviqBiz, not the staff member's name
    assert activity[0]["details"]["by"] == "PaviqBiz support"


def test_record_bank_transfer_and_complimentary_period(
    admin: TestClient, business: tuple[TestClient, dict[str, Any]]
) -> None:
    owner, org = business
    paid = admin.post(
        f"{ADMIN}/businesses/{org['id']}/payments",
        json={"plan_code": "PRO", "cycle": "YEARLY", "amount": "9990", "reference": "NEFT 1234",
              "note": "Paid by bank transfer"},
    )  # fmt: skip
    assert paid.status_code == 200, paid.text
    data = paid.json()["data"]
    assert (
        data["subscription"]["plan"]["code"] == "PRO" and data["subscription"]["cycle"] == "YEARLY"
    )
    assert data["payments"][0]["provider"] == "MANUAL" and data["payments"][0]["invoice_number"]
    assert data["total_paid"] == "9990.00"
    # The owner sees it in their billing history, with an invoice.
    history = owner.get("/api/v1/billing/payments").json()["data"]
    assert history[0]["reference"] == "NEFT 1234"
    assert owner.get(f"/api/v1/billing/payments/{history[0]['id']}/invoice.pdf").status_code == 200

    gift = admin.post(
        f"{ADMIN}/businesses/{org['id']}/payments",
        json={"plan_code": "PRO", "cycle": "MONTHLY", "amount": "0", "note": "Launch offer"},
    )
    assert gift.status_code == 200
    assert gift.json()["data"]["payments"][0]["invoice_number"] is None  # nothing was charged


def test_suspend_and_lift(
    admin: TestClient, business: tuple[TestClient, dict[str, Any]], db_session: Session
) -> None:
    owner, org = business
    response = admin.post(
        f"{ADMIN}/businesses/{org['id']}/suspend", json={"reason": "Chargeback under review"}
    )
    assert response.status_code == 200
    blocked = owner.get("/api/v1/customers")
    assert (
        blocked.status_code == 403
        and "Chargeback under review" in blocked.json()["error"]["message"]
    )
    again = admin.post(f"{ADMIN}/businesses/{org['id']}/suspend", json={"reason": "twice"})
    assert again.status_code == 409
    listed = admin.get(f"{ADMIN}/businesses", params={"status": "SUSPENDED"}).json()["data"]
    assert [b["id"] for b in listed] == [org["id"]]

    lifted = admin.post(f"{ADMIN}/businesses/{org['id']}/unsuspend", json={"note": "Resolved"})
    assert lifted.status_code == 200
    assert owner.get("/api/v1/customers").status_code == 200
    actions = [a["action"] for a in admin.get(f"{ADMIN}/audit").json()["data"]]
    assert actions[:2] == ["business.unsuspended", "business.suspended"]


def test_plan_changes_are_audited_and_guarded(admin: TestClient, support: TestClient) -> None:
    plans = admin.get(f"{ADMIN}/plans").json()["data"]
    growth = next(p for p in plans if p["code"] == "GROWTH")
    starter = next(p for p in plans if p["code"] == "STARTER")

    assert (
        support.patch(
            f"{ADMIN}/plans/{growth['id']}", json={"price_monthly": "1", "note": "x x"}
        ).status_code
        == 403
    )
    response = admin.patch(
        f"{ADMIN}/plans/{growth['id']}",
        json={"price_monthly": "549", "max_members": None, "note": "New pricing from November"},
    )
    assert response.status_code == 200, response.text
    updated = next(p for p in response.json()["data"] if p["code"] == "GROWTH")
    assert updated["price_monthly"] == "549.00" and updated["max_members"] is None  # unlimited

    entry = admin.get(f"{ADMIN}/audit").json()["data"][0]
    assert entry["action"] == "plan.updated"
    assert entry["details"]["before"]["price_monthly"] == "499.00"
    assert entry["details"]["after"]["price_monthly"] == "549.00"

    withdraw = admin.patch(
        f"{ADMIN}/plans/{starter['id']}", json={"is_available": False, "note": "no free plan"}
    )
    assert withdraw.status_code == 409
    charge = admin.patch(
        f"{ADMIN}/plans/{starter['id']}", json={"price_monthly": "10", "note": "charge"}
    )
    assert charge.status_code == 409
    free_paid = admin.patch(
        f"{ADMIN}/plans/{growth['id']}", json={"price_yearly": "0", "note": "oops"}
    )
    assert free_paid.status_code == 409


def test_unknown_business_is_404(admin: TestClient) -> None:
    response = admin.get(f"{ADMIN}/businesses/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404
