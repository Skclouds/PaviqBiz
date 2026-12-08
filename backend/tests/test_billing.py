"""Phase 19: plans, prepaid billing, entitlements, limits and the subscription lifecycle."""

import json
from collections.abc import Callable, Iterator
from contextlib import nullcontext
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.billing.provider import (
    FAKE_SUCCESS_SIGNATURE,
    PaymentProviderError,
    RazorpayProvider,
    fake_provider,
)
from app.core.config import Settings, get_settings
from app.mail.backends import memory_backend
from app.models.base import utc_now
from app.models.billing import BillingCycle, BillingPayment, Plan, Subscription, SubscriptionStatus
from app.models.job import Job
from app.models.organization import Organization
from app.services.billing_service import add_period, run_lifecycle
from app.worker import run_once
from tests.helpers import (
    create_customer,
    join_as_staff,
    me,
    owner_with_business,
    signup,
    verify_email,
)

BILLING = "/api/v1/billing"


@pytest.fixture(autouse=True)
def clean_fake_provider() -> Iterator[None]:
    fake_provider.fail_next.clear()
    yield
    fake_provider.fail_next.clear()


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def checkout(client: TestClient, plan: str = "GROWTH", cycle: str = "MONTHLY") -> dict[str, Any]:
    response = client.post(f"{BILLING}/checkout", json={"plan_code": plan, "cycle": cycle})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def pay(client: TestClient, plan: str = "GROWTH", cycle: str = "MONTHLY") -> dict[str, Any]:
    order = checkout(client, plan, cycle)
    response = client.post(
        f"{BILLING}/payments/{order['payment_id']}/verify",
        json={
            "provider_payment_id": f"pay_{order['order_id'][-10:]}",
            "signature": FAKE_SUCCESS_SIGNATURE,
        },
    )
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def summary(client: TestClient) -> dict[str, Any]:
    response = client.get(BILLING)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def quote_for(data: dict[str, Any], plan: str, cycle: str) -> dict[str, Any]:
    return next(q for q in data["quotes"] if q["plan_code"] == plan and q["cycle"] == cycle)


def subscription_of(db: Session, client: TestClient) -> Subscription:
    org_id = me(client)["organization"]["id"]
    sub = db.scalar(select(Subscription).where(Subscription.organization_id == org_id))
    assert sub is not None
    db.refresh(sub)
    return sub


def to_starter(db: Session, client: TestClient) -> None:
    """Ends the trial (as the worker would) so the business is on Starter."""
    sub = subscription_of(db, client)
    run_lifecycle(db, (sub.trial_ends_at or utc_now()) + timedelta(minutes=1))
    assert subscription_of(db, client).plan.code == "STARTER"


# ---- trial, summary, permissions --------------------------------------------------------


def test_new_business_starts_a_growth_trial(owner: TestClient) -> None:
    sub = me(owner)["organization"]["subscription"]
    assert sub["plan_code"] == "GROWTH" and sub["status"] == "TRIALING"
    assert set(sub["features"]) == {"PURCHASES", "MESSAGING", "AI_ASSISTANT"}
    data = summary(owner)
    assert [p["code"] for p in data["plans"]] == ["STARTER", "GROWTH", "PRO"]
    assert data["usage"]["members"] == 1 and data["usage"]["max_members"] == 5
    assert data["payment_mode"] == "fake"
    growth = quote_for(data, "GROWTH", "MONTHLY")
    assert growth["amount"] == "499.00" and growth["starts"] == "now" and growth["credit"] == "0.00"
    assert not any(q["plan_code"] == "STARTER" for q in data["quotes"])


def test_staff_cannot_see_or_pay_for_the_plan(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    assert staff.get(BILLING).status_code == 403
    response = staff.post(f"{BILLING}/checkout", json={"plan_code": "GROWTH", "cycle": "MONTHLY"})
    assert response.status_code == 403
    assert "billing:manage" not in me(staff)["organization"]["permissions"]


# ---- paying -------------------------------------------------------------------------------


def test_paying_activates_the_plan_with_an_invoice(owner: TestClient, db_session: Session) -> None:
    result = pay(owner, "GROWTH", "MONTHLY")
    payment, sub = result["payment"], result["subscription"]
    assert payment["status"] == "PAID" and payment["amount"] == "499.00"
    assert payment["invoice_number"].startswith("PB/20") and payment["invoice_number"].endswith(
        "/0001"
    )
    assert (
        sub["status"] == "ACTIVE" and sub["plan"]["code"] == "GROWTH" and sub["cycle"] == "MONTHLY"
    )
    assert me(owner)["organization"]["subscription"]["status"] == "ACTIVE"

    history = owner.get(f"{BILLING}/payments").json()["data"]
    assert [p["id"] for p in history] == [payment["id"]]
    pdf = owner.get(f"{BILLING}/payments/{payment['id']}/invoice.pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert pdf.headers["cache-control"] == "private, no-store"
    # The owner is told by email (via the worker).
    kinds = [
        j.payload["kind"]
        for j in db_session.scalars(select(Job).where(Job.kind == "email.billing"))
    ]
    assert kinds == ["paid"]


def test_verifying_twice_grants_the_period_once(owner: TestClient) -> None:
    order = checkout(owner)
    body = {"provider_payment_id": "pay_twice123", "signature": FAKE_SUCCESS_SIGNATURE}
    first = owner.post(f"{BILLING}/payments/{order['payment_id']}/verify", json=body)
    second = owner.post(f"{BILLING}/payments/{order['payment_id']}/verify", json=body)
    assert first.status_code == second.status_code == 200
    assert (
        first.json()["data"]["subscription"]["current_period_end"]
        == (second.json()["data"]["subscription"]["current_period_end"])
    )
    assert len(owner.get(f"{BILLING}/payments").json()["data"]) == 1


def test_a_forged_signature_grants_nothing(owner: TestClient) -> None:
    order = checkout(owner)
    response = owner.post(
        f"{BILLING}/payments/{order['payment_id']}/verify",
        json={"provider_payment_id": "pay_forged", "signature": "deadbeef"},
    )
    assert response.status_code == 402
    assert response.json()["error"]["code"] == "PAYMENT_NOT_CONFIRMED"
    assert summary(owner)["subscription"]["status"] == "TRIALING"
    assert owner.get(f"{BILLING}/payments").json()["data"] == []  # unpaid attempts aren't history


def test_repeated_checkout_reuses_the_order(owner: TestClient) -> None:
    assert checkout(owner)["order_id"] == checkout(owner)["order_id"]
    assert checkout(owner, cycle="YEARLY")["amount"] == "4990.00"


def test_checkout_rejects_free_and_unknown_plans(owner: TestClient) -> None:
    starter = owner.post(f"{BILLING}/checkout", json={"plan_code": "STARTER", "cycle": "MONTHLY"})
    assert (
        starter.status_code == 409 and starter.json()["error"]["code"] == "PLAN_CHANGE_NOT_ALLOWED"
    )
    unknown = owner.post(f"{BILLING}/checkout", json={"plan_code": "GOLD", "cycle": "MONTHLY"})
    assert unknown.status_code == 404


def test_failed_checkout_is_recorded(owner: TestClient) -> None:
    order = checkout(owner)
    response = owner.post(
        f"{BILLING}/payments/{order['payment_id']}/failed", json={"reason": "Card declined"}
    )
    assert response.json()["data"]["status"] == "FAILED"
    history = owner.get(f"{BILLING}/payments").json()["data"]
    assert history[0]["failure_reason"] == "Card declined"
    # A failed attempt has no invoice.
    assert owner.get(f"{BILLING}/payments/{order['payment_id']}/invoice.pdf").status_code == 404


def test_provider_outage_is_explained(owner: TestClient) -> None:
    fake_provider.fail_next.append(
        PaymentProviderError("We couldn't reach the payment service. Please try again in a minute.")
    )
    response = owner.post(f"{BILLING}/checkout", json={"plan_code": "GROWTH", "cycle": "MONTHLY"})
    assert response.status_code == 409
    assert "couldn't reach the payment service" in response.json()["error"]["message"]


def test_payments_can_be_turned_off(owner: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "PAYMENT_PROVIDER", "disabled")
    response = owner.post(f"{BILLING}/checkout", json={"plan_code": "GROWTH", "cycle": "MONTHLY"})
    assert response.status_code == 409 and response.json()["error"]["code"] == "PAYMENTS_DISABLED"
    assert summary(owner)["payment_mode"] == "disabled"


# ---- renewals, upgrades, downgrades ------------------------------------------------------


def test_renewing_early_follows_the_current_period(owner: TestClient) -> None:
    first = pay(owner)["subscription"]
    renewal = quote_for(summary(owner), "GROWTH", "MONTHLY")
    assert renewal["starts"] == "after" and renewal["starts_on"] == first["current_period_end"]
    result = pay(owner)
    assert result["subscription"]["current_period_end"] == first["current_period_end"]
    queued = result["subscription"]["queued"]
    assert len(queued) == 1 and queued[0]["period_start"] == first["current_period_end"]
    assert me(owner)["organization"]["subscription"]["renewal_paid"] is True
    # Something else is already paid for next: switching plans has to wait.
    blocked = quote_for(summary(owner), "PRO", "MONTHLY")
    assert blocked["blocked_reason"] and "already paid" in blocked["blocked_reason"]


def test_upgrading_credits_the_unused_days(owner: TestClient) -> None:
    pay(owner, "GROWTH", "MONTHLY")
    upgrade = quote_for(summary(owner), "PRO", "MONTHLY")
    assert upgrade["starts"] == "now"
    credit = Decimal(upgrade["credit"])
    sub = summary(owner)["subscription"]
    start = datetime.fromisoformat(sub["current_period_start"])
    end = datetime.fromisoformat(sub["current_period_end"])
    days_left = (end - utc_now()).days  # whole days: today isn't credited
    expected = Decimal(499) * days_left / (end - start).days
    assert credit == expected.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    assert Decimal("450") < credit < Decimal("499")  # nearly the whole month is unused
    assert Decimal(upgrade["amount"]) == Decimal("999.00") - credit
    result = pay(owner, "PRO", "MONTHLY")
    assert result["subscription"]["plan"]["code"] == "PRO"
    assert result["payment"]["credit"] == upgrade["credit"]


def test_cheaper_plan_starts_when_the_current_period_ends(owner: TestClient) -> None:
    current = pay(owner, "PRO", "MONTHLY")["subscription"]
    downgrade = quote_for(summary(owner), "GROWTH", "MONTHLY")
    assert downgrade["starts"] == "after" and downgrade["credit"] == "0.00"
    result = pay(owner, "GROWTH", "MONTHLY")["subscription"]
    assert result["plan"]["code"] == "PRO"  # still Pro until the paid month ends
    assert result["queued"][0]["plan_name"] == "Growth"
    assert result["queued"][0]["period_start"] == current["current_period_end"]


def test_yearly_to_monthly_upgrade_must_wait(owner: TestClient) -> None:
    pay(owner, "GROWTH", "YEARLY")
    blocked = quote_for(summary(owner), "PRO", "MONTHLY")
    assert blocked["blocked_reason"] and "yearly" in blocked["blocked_reason"]
    assert quote_for(summary(owner), "PRO", "YEARLY")["blocked_reason"] is None


def test_periods_are_calendar_months_in_ist() -> None:
    from datetime import UTC

    # 31 Jan 10:00 IST -> 28 Feb 10:00 IST (no 31 Feb); a year from 29 Feb -> 28 Feb.
    start = datetime(2027, 1, 31, 4, 30, tzinfo=UTC)
    assert add_period(start, BillingCycle.MONTHLY) == datetime(2027, 2, 28, 4, 30, tzinfo=UTC)
    leap = datetime(2028, 2, 29, 4, 30, tzinfo=UTC)
    assert add_period(leap, BillingCycle.YEARLY) == datetime(2029, 2, 28, 4, 30, tzinfo=UTC)


# ---- lifecycle ----------------------------------------------------------------------------


def test_trial_reminder_then_move_to_starter(owner: TestClient, db_session: Session) -> None:
    sub = subscription_of(db_session, owner)
    assert sub.trial_ends_at is not None
    run_lifecycle(db_session, sub.trial_ends_at - timedelta(days=2))
    run_lifecycle(db_session, sub.trial_ends_at - timedelta(days=1))  # reminder only once
    run_lifecycle(db_session, sub.trial_ends_at + timedelta(minutes=1))
    sub = subscription_of(db_session, owner)
    assert sub.plan.code == "STARTER" and sub.status is SubscriptionStatus.ACTIVE
    kinds = [
        j.payload["kind"]
        for j in db_session.scalars(select(Job).where(Job.kind == "email.billing"))
    ]
    assert kinds == ["trial_ending", "starter_trial_ended"]
    activity = owner.get("/api/v1/organizations/current/activity").json()["data"]
    assert activity[0]["action"] == "subscription.moved_to_starter"


def test_unrenewed_period_gets_grace_then_starter(owner: TestClient, db_session: Session) -> None:
    pay(owner)
    end = subscription_of(db_session, owner).current_period_end
    assert end is not None
    run_lifecycle(db_session, end - timedelta(days=6))
    run_lifecycle(db_session, end - timedelta(hours=12))
    run_lifecycle(db_session, end + timedelta(minutes=1))
    sub = subscription_of(db_session, owner)
    assert sub.status is SubscriptionStatus.PAST_DUE and sub.plan.code == "GROWTH"
    assert sub.grace_ends_at == end + timedelta(days=7)
    # Features stay during grace.
    assert "PURCHASES" in me(owner)["organization"]["subscription"]["features"]
    run_lifecycle(db_session, end + timedelta(days=7, minutes=1))
    sub = subscription_of(db_session, owner)
    assert sub.plan.code == "STARTER" and sub.status is SubscriptionStatus.ACTIVE
    kinds = [
        j.payload["kind"]
        for j in db_session.scalars(select(Job).where(Job.kind == "email.billing"))
    ]
    assert kinds == ["paid", "renew_7d", "renew_1d", "past_due", "starter_period_ended"]


def test_queued_period_starts_on_time(owner: TestClient, db_session: Session) -> None:
    pay(owner, "PRO", "MONTHLY")
    pay(owner, "GROWTH", "MONTHLY")
    end = subscription_of(db_session, owner).current_period_end
    assert end is not None
    run_lifecycle(db_session, end + timedelta(minutes=1))
    sub = subscription_of(db_session, owner)
    assert sub.plan.code == "GROWTH" and sub.status is SubscriptionStatus.ACTIVE
    assert sub.current_period_start == end
    assert summary(owner)["subscription"]["queued"] == []


def test_renewing_during_grace_restarts_today(owner: TestClient, db_session: Session) -> None:
    pay(owner)
    end = subscription_of(db_session, owner).current_period_end
    assert end is not None
    run_lifecycle(db_session, end + timedelta(minutes=1))
    assert subscription_of(db_session, owner).status is SubscriptionStatus.PAST_DUE
    renewal = quote_for(summary(owner), "GROWTH", "MONTHLY")
    assert renewal["starts"] == "now"
    sub = pay(owner)["subscription"]
    assert sub["status"] == "ACTIVE" and sub["grace_ends_at"] is None


def test_billing_emails_go_to_confirmed_owners(owner: TestClient, db_session: Session) -> None:
    verify_email(owner, "owner@example.com")
    memory_backend.outbox.clear()
    pay(owner)
    run_once(lambda: nullcontext(db_session), "test-worker")
    sent = [e for e in memory_backend.outbox if e.template == "billing_paid"]
    assert len(sent) == 1 and sent[0].to == "owner@example.com"
    assert "₹499" in sent[0].text and "Growth" in sent[0].subject


# ---- entitlements and limits ----------------------------------------------------------------


def test_starter_member_limit_counts_invitations(
    owner: TestClient, make_client: Callable[[], TestClient], db_session: Session
) -> None:
    verify_email(owner, "owner@example.com")
    to_starter(db_session, owner)  # 2 members allowed
    invite = owner.post(
        "/api/v1/organizations/current/invitations",
        json={"email": "a@example.com", "role": "STAFF"},
    )
    assert invite.status_code == 201, invite.text
    signup(make_client(), "b@example.com")
    blocked = owner.post(
        "/api/v1/organizations/current/members", json={"email": "b@example.com", "role": "STAFF"}
    )
    assert blocked.status_code == 403
    error = blocked.json()["error"]
    assert error["code"] == "PLAN_LIMIT_REACHED" and "2 team members" in error["message"]
    # Re-inviting the same person replaces their invitation, so it doesn't need a new seat.
    again = owner.post(
        "/api/v1/organizations/current/invitations",
        json={"email": "a@example.com", "role": "STAFF"},
    )
    assert again.status_code == 201


def test_monthly_sales_limit(owner: TestClient, db_session: Session) -> None:
    to_starter(db_session, owner)
    db_session.execute(update(Plan).where(Plan.code == "STARTER").values(max_sales_per_month=2))
    db_session.commit()
    sale = {"items": [{"description": "Tea", "quantity": 1, "unit_price": "10"}]}
    assert owner.post("/api/v1/sales", json=sale).status_code == 201
    assert owner.post("/api/v1/sales", json=sale).status_code == 201
    blocked = owner.post("/api/v1/sales", json=sale)
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "PLAN_LIMIT_REACHED"
    assert "2 sales this month" in blocked.json()["error"]["message"]
    usage = summary(owner)["usage"]
    assert usage["sales_this_month"] == 2 and usage["max_sales_per_month"] == 2
    # Taking payments is never blocked.
    first = owner.get("/api/v1/sales").json()["data"][0]
    paid = owner.post(
        f"/api/v1/sales/{first['id']}/payments", json={"amount": "10", "method": "CASH"}
    )
    assert paid.status_code == 201, paid.text


def test_paid_features_need_a_plan_that_includes_them(
    owner: TestClient, db_session: Session
) -> None:
    supplier = owner.post("/api/v1/suppliers", json={"name": "Agarwal Wholesale"})
    assert supplier.status_code == 201  # Growth trial includes purchases
    customer = create_customer(owner, phone="+919876543210")
    to_starter(db_session, owner)
    blocked = owner.post("/api/v1/suppliers", json={"name": "Second Supplier"})
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "FEATURE_NOT_IN_PLAN"
    assert "Starter plan" in blocked.json()["error"]["message"]
    # Existing data stays visible.
    assert owner.get("/api/v1/suppliers").status_code == 200
    assert owner.get("/api/v1/purchases").status_code == 200
    preview = owner.post(
        "/api/v1/messages/preview", json={"kind": "STATEMENT", "customer_id": customer["id"]}
    )
    assert preview.status_code == 403 and preview.json()["error"]["code"] == "FEATURE_NOT_IN_PLAN"
    assert me(owner)["organization"]["subscription"]["features"] == []


def test_staff_see_permission_error_before_plan_error(
    owner: TestClient, make_client: Callable[[], TestClient], db_session: Session
) -> None:
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    to_starter(db_session, owner)
    response = staff.post("/api/v1/suppliers", json={"name": "X"})
    assert response.json()["error"]["code"] == "PERMISSION_DENIED"


# ---- Razorpay webhook --------------------------------------------------------------------


def webhook(
    client: TestClient, event: dict[str, Any], *, signature: str | None = None
) -> httpx.Response:
    body = json.dumps(event).encode()
    sig = signature if signature is not None else fake_provider.sign_webhook(body)
    response: httpx.Response = client.post(
        "/api/v1/webhooks/razorpay",
        content=body,
        headers={"X-Razorpay-Signature": sig, "Content-Type": "application/json"},
    )
    return response


def captured(order: dict[str, Any], amount_paise: int | None = None) -> dict[str, Any]:
    return {
        "event": "payment.captured",
        "payload": {"payment": {"entity": {
            "id": "pay_webhook001", "order_id": order["order_id"],
            "amount": amount_paise if amount_paise is not None else order["amount_paise"],
            "status": "captured",
        }}},
    }  # fmt: skip


def test_webhook_confirms_a_payment_when_the_browser_was_closed(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    order = checkout(owner)
    anonymous = make_client()
    assert webhook(anonymous, captured(order)).text == "paid"
    assert webhook(anonymous, captured(order)).text == "already paid"
    data = summary(owner)
    assert data["subscription"]["status"] == "ACTIVE"
    assert len(owner.get(f"{BILLING}/payments").json()["data"]) == 1


def test_webhook_rejects_bad_signatures_and_wrong_amounts(owner: TestClient) -> None:
    order = checkout(owner)
    forged = webhook(owner, captured(order), signature="0" * 64)
    assert forged.status_code == 403
    assert webhook(owner, captured(order, amount_paise=100)).text == "ignored"
    unknown = {**captured(order)}
    unknown["payload"]["payment"]["entity"]["order_id"] = "order_someone_else"
    assert webhook(owner, unknown).text == "ignored"
    assert summary(owner)["subscription"]["status"] == "TRIALING"


def test_webhook_records_failures(owner: TestClient) -> None:
    order = checkout(owner)
    event = captured(order)
    event["event"] = "payment.failed"
    event["payload"]["payment"]["entity"]["error_description"] = "UPI request expired"
    assert webhook(owner, event).text == "failed"
    assert (
        owner.get(f"{BILLING}/payments").json()["data"][0]["failure_reason"]
        == "UPI request expired"
    )


# ---- GST on PaviqBiz invoices --------------------------------------------------------------


@pytest.mark.parametrize(
    ("state", "split"),
    [("Maharashtra", {"cgst": "38.06", "sgst": "38.06", "igst": "0.00"}),
     ("Karnataka", {"cgst": "0.00", "sgst": "0.00", "igst": "76.12"})],
)  # fmt: skip
def test_gst_tax_invoice_when_gstin_is_configured(
    owner: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    state: str,
    split: dict[str, str],
) -> None:
    monkeypatch.setattr(get_settings(), "BILLING_SELLER_GSTIN", "27AAAAA0000A1Z5")  # Maharashtra
    owner.patch("/api/v1/organizations/current", json={"state": state})
    payment = pay(owner)["payment"]
    row = db_session.get(BillingPayment, payment["id"])
    assert row is not None
    assert row.taxable_value == Decimal("422.88")  # 499 / 1.18
    assert {
        "cgst": f"{row.cgst:.2f}",
        "sgst": f"{row.sgst:.2f}",
        "igst": f"{row.igst:.2f}",
    } == split
    assert row.buyer_snapshot and row.buyer_snapshot["name"] == "Sharma Traders"
    assert summary(owner)["gst_invoices"] is True
    pdf = owner.get(f"{BILLING}/payments/{payment['id']}/invoice.pdf")
    assert pdf.status_code == 200


def test_receipt_without_gstin_has_no_tax_lines(owner: TestClient, db_session: Session) -> None:
    payment = pay(owner)["payment"]
    row = db_session.get(BillingPayment, payment["id"])
    assert row is not None and row.taxable_value is None and row.cgst is None


# ---- suspension (set by platform admins) ----------------------------------------------------


def test_suspended_business_is_blocked_but_told_why(owner: TestClient, db_session: Session) -> None:
    org_id = me(owner)["organization"]["id"]
    db_session.execute(
        update(Organization)
        .where(Organization.id == org_id)
        .values(suspended_at=utc_now(), suspension_reason="Payment dispute")
    )
    db_session.commit()  # (only releases the test's savepoint) so a failed request can't undo it
    response = owner.get("/api/v1/customers")
    assert response.status_code == 403
    error = response.json()["error"]
    assert error["code"] == "ORGANIZATION_SUSPENDED" and "Payment dispute" in error["message"]
    session = me(owner)["organization"]
    assert session["suspended"] is True and session["suspension_reason"] == "Payment dispute"


# ---- the Razorpay client itself -------------------------------------------------------------


def razorpay(handler: Callable[[httpx.Request], httpx.Response]) -> RazorpayProvider:
    settings = Settings(
        PAYMENT_PROVIDER="razorpay",
        RAZORPAY_KEY_ID="rzp_test_key",
        RAZORPAY_KEY_SECRET="test-secret",  # noqa: S106
        RAZORPAY_WEBHOOK_SECRET="hook-secret",  # noqa: S106
    )
    return RazorpayProvider(settings, transport=httpx.MockTransport(handler))


def test_razorpay_order_is_created_with_basic_auth() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": "order_ABC123"})

    order_id = razorpay(handler).create_order(amount_paise=49900, receipt="pb_1", notes={"a": "b"})
    assert order_id == "order_ABC123"
    request = seen[0]
    assert request.url.path == "/v1/orders" and request.headers["authorization"].startswith(
        "Basic "
    )
    assert json.loads(request.content) == {
        "amount": 49900,
        "currency": "INR",
        "receipt": "pb_1",
        "notes": {"a": "b"},
    }


def test_razorpay_signatures() -> None:
    import hashlib
    import hmac

    provider = razorpay(lambda r: httpx.Response(200, json={}))
    good = hmac.new(b"test-secret", b"order_1|pay_1", hashlib.sha256).hexdigest()
    assert provider.verify_checkout(order_id="order_1", payment_id="pay_1", signature=good)
    assert not provider.verify_checkout(order_id="order_2", payment_id="pay_1", signature=good)
    body = b'{"event":"payment.captured"}'
    hook = hmac.new(b"hook-secret", body, hashlib.sha256).hexdigest()
    assert provider.verify_webhook(body, hook)
    assert not provider.verify_webhook(body, None) and not provider.verify_webhook(
        body + b" ", hook
    )


def test_razorpay_errors_are_explained() -> None:
    busy = razorpay(lambda r: httpx.Response(503))
    with pytest.raises(PaymentProviderError, match="busy"):
        busy.create_order(amount_paise=100, receipt="r", notes={})
    refused = razorpay(
        lambda r: httpx.Response(400, json={"error": {"description": "Authentication failed"}})
    )
    with pytest.raises(PaymentProviderError, match="Authentication failed"):
        refused.fetch_payment("pay_1")

    def offline(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    with pytest.raises(PaymentProviderError, match="couldn't reach"):
        razorpay(offline).create_order(amount_paise=100, receipt="r", notes={})


def test_production_refuses_fake_payments_and_incomplete_razorpay_keys() -> None:
    from pydantic import ValidationError

    production: dict[str, Any] = {
        "ENVIRONMENT": "production",
        "SECRET_KEY": "x" * 40,
        "CORS_ORIGINS": "https://app.example.com",
        "APP_URL": "https://app.example.com",
        "EMAIL_BACKEND": "smtp",
        "SMTP_HOST": "smtp.example.com",
        "EMAIL_FROM": "PaviqBiz <no-reply@example.com>",
        "WHATSAPP_PROVIDER": "disabled",
    }
    with pytest.raises(ValidationError, match="PAYMENT_PROVIDER=fake"):
        Settings(**production, PAYMENT_PROVIDER="fake")
    with pytest.raises(ValidationError, match="RAZORPAY_KEY_ID"):
        Settings(**production, PAYMENT_PROVIDER="razorpay", RAZORPAY_KEY_ID="rzp_live_x")
    assert Settings(**production).payment_provider == "disabled"


def test_webhook_rejects_non_ascii_signatures_without_crashing(owner: TestClient) -> None:
    order = checkout(owner)
    response = owner.post(
        "/api/v1/webhooks/razorpay",
        content=json.dumps(captured(order)).encode(),
        # Raw bytes: the server decodes them as latin-1 into a non-ASCII str.
        headers={"X-Razorpay-Signature": b"\xe9" * 64, "Content-Type": "application/json"},
    )
    assert response.status_code == 403


def test_webhook_refuses_oversized_bodies(owner: TestClient) -> None:
    response = owner.post(
        "/api/v1/webhooks/razorpay",
        content=b"x" * 1_000_001,
        headers={"X-Razorpay-Signature": "0" * 64, "Content-Type": "application/json"},
    )
    assert response.status_code == 413
