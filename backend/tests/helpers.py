"""Small helpers that drive the API like a real browser would."""

from typing import Any

from fastapi.testclient import TestClient

PASSWORD = "Sup3r-secret"


def signup(
    client: TestClient, email: str, full_name: str = "Test User", password: str = PASSWORD
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/auth/signup", json={"full_name": full_name, "email": email, "password": password}
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def login(client: TestClient, email: str, password: str = PASSWORD) -> dict[str, Any]:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def create_business(client: TestClient, name: str = "Sharma Traders") -> dict[str, Any]:
    response = client.post("/api/v1/organizations", json={"name": name})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def owner_with_business(
    client: TestClient, email: str, business: str = "Sharma Traders"
) -> dict[str, Any]:
    signup(client, email)
    return create_business(client, business)


def add_member(client: TestClient, email: str, role: str = "STAFF") -> dict[str, Any]:
    response = client.post(
        "/api/v1/organizations/current/members", json={"email": email, "role": role}
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def me(client: TestClient) -> dict[str, Any]:
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def create_customer(client: TestClient, **fields: Any) -> dict[str, Any]:
    response = client.post("/api/v1/customers", json={"name": "Ravi Kumar", **fields})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def create_product(client: TestClient, **fields: Any) -> dict[str, Any]:
    response = client.post(
        "/api/v1/products", json={"name": "LED Bulb 9W", "price": "120.00", **fields}
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def join_as_staff(owner: TestClient, staff: TestClient, email: str) -> None:
    """Signs `staff` up, adds them to the owner's business and switches them into it."""
    signup(staff, email)
    add_member(owner, email)
    response = staff.post(
        "/api/v1/auth/switch-organization",
        json={"organization_id": me(owner)["organization"]["id"]},
    )
    assert response.status_code == 200, response.text


# ---- emails (Phase 13: the test email backend keeps sent messages in memory) ---------------


def emails_to(address: str) -> list[Any]:
    from app.mail.backends import memory_backend

    return [e for e in memory_backend.outbox if e.to == address]


def link_token(address: str, template: str) -> str:
    """The token from the latest `template` email sent to `address` (links end in #token=…)."""
    import re

    sent = [e for e in emails_to(address) if e.template == template]
    assert sent, f"no {template} email to {address}"
    match = re.search(r"#token=([A-Za-z0-9_\-]+)", sent[-1].text)
    assert match, "no link in the email"
    return match.group(1)


def verify_email(client: TestClient, address: str) -> None:
    token = link_token(address, "verify_email")
    response = client.post("/api/v1/auth/verify-email", json={"token": token})
    assert response.status_code == 200, response.text
