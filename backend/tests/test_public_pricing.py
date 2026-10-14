"""The landing page's pricing comes from the same plans billing enforces, and stays hidden until
PaviqLabs publishes it."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.billing import Plan
from tests.helpers import owner_with_business

URL = "/api/v1/public/pricing"


@pytest.fixture
def published() -> Iterator[None]:
    settings = get_settings()
    before = settings.PUBLISH_PRICING
    settings.PUBLISH_PRICING = True
    yield
    settings.PUBLISH_PRICING = before


def test_nothing_commercial_is_shown_until_published(client: TestClient) -> None:
    response = client.get(URL)
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["published"] is False
    assert data["trial_days"] is None and data["grace_days"] is None
    # Plan names and features are public; prices and limits are withheld.
    assert [p["code"] for p in data["plans"]] == ["STARTER", "GROWTH", "PRO"]
    for plan in data["plans"]:
        assert plan["price_monthly"] is None and plan["price_yearly"] is None
        assert plan["max_members"] is None and plan["max_sales_per_month"] is None
    assert "MESSAGING" in data["plans"][1]["features"]
    assert data["trial_plan_name"] is None
    assert data["assistant_available"] is False  # not configured in tests
    assert "499" not in response.text and "999" not in response.text


def test_published_plans_match_the_billing_plans(
    client: TestClient, db_session: Session, published: None
) -> None:
    data = client.get(URL).json()["data"]
    plans = db_session.scalars(select(Plan).where(Plan.is_available).order_by(Plan.sort_order))
    expected = [
        (p.code, f"{p.price_monthly:.2f}", f"{p.price_yearly:.2f}", p.max_members,
         p.max_sales_per_month, p.features)
        for p in plans
    ]  # fmt: skip
    actual = [
        (p["code"], p["price_monthly"], p["price_yearly"], p["max_members"],
         p["max_sales_per_month"], p["features"])
        for p in data["plans"]
    ]  # fmt: skip
    assert actual == expected
    assert data["trial_days"] == get_settings().TRIAL_DAYS
    assert data["trial_plan_name"] == "Growth"
    assert data["grace_days"] == get_settings().BILLING_GRACE_DAYS
    assert data["online_payment"] == "test"  # development uses the test provider


def test_edits_in_the_admin_console_show_up_publicly(
    client: TestClient, db_session: Session, published: None
) -> None:
    db_session.execute(update(Plan).where(Plan.code == "PRO").values(is_available=False))
    db_session.execute(update(Plan).where(Plan.code == "GROWTH").values(price_monthly=549))
    db_session.commit()
    plans = {p["code"]: p for p in client.get(URL).json()["data"]["plans"]}
    assert "PRO" not in plans
    assert plans["GROWTH"]["price_monthly"] == "549.00"


def test_no_private_billing_data(client: TestClient, published: None) -> None:
    owner_with_business(client, "owner@example.com")
    body = client.get(URL).text
    for private in ("organization", "subscription", "owner@example.com", 'id"'):
        assert private not in body
