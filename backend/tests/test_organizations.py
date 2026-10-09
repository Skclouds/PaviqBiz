from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.helpers import add_member, create_business, me, owner_with_business, signup

CURRENT = "/api/v1/organizations/current"
MEMBERS = f"{CURRENT}/members"


def test_onboarding_creates_business_with_owner(client: TestClient) -> None:
    signup(client, "owner@example.com", full_name="Ravi Kumar")

    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Kumar  Electricals",
            "business_type": "Retail",
            "phone": "+91 98765 43210",
            "city": "Pune",
            "state": "Maharashtra",
            "gstin": "27aapfu0939f1zv",
        },
    )

    assert response.status_code == 201
    org = response.json()["data"]
    assert org["name"] == "Kumar Electricals"
    assert org["gstin"] == "27AAPFU0939F1ZV"

    session = me(client)
    assert session["organization"]["id"] == org["id"]
    assert session["organization"]["role"] == "OWNER"
    assert "members:manage" in session["organization"]["permissions"]


def test_business_endpoints_require_a_business(client: TestClient) -> None:
    signup(client, "no-org@example.com")
    response = client.get(CURRENT)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ORGANIZATION_REQUIRED"


def test_business_validation(client: TestClient) -> None:
    signup(client, "valid@example.com")
    response = client.post(
        "/api/v1/organizations", json={"name": "A", "gstin": "123", "phone": "abc"}
    )
    assert response.status_code == 422
    fields = {d["field"] for d in response.json()["error"]["details"]}
    assert fields == {"name", "gstin", "phone"}


def test_owner_updates_business(client: TestClient) -> None:
    owner_with_business(client, "update@example.com")
    response = client.patch(CURRENT, json={"city": "Nagpur", "phone": ""})
    assert response.status_code == 200
    assert response.json()["data"]["city"] == "Nagpur"
    assert response.json()["data"]["phone"] is None
    assert client.patch(CURRENT, json={"name": None}).status_code == 422


def test_owner_adds_existing_user_as_staff(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    signup(make_client(), "staff@example.com", full_name="Anita Staff")

    unknown = owner.post(MEMBERS, json={"email": "ghost@example.com"})
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "USER_NOT_FOUND"

    member = add_member(owner, "STAFF@example.com")
    assert member["full_name"] == "Anita Staff"
    assert member["role"] == "STAFF"

    duplicate = owner.post(MEMBERS, json={"email": "staff@example.com"})
    assert duplicate.status_code == 409

    emails = [m["email"] for m in owner.get(MEMBERS).json()["data"]]
    assert emails == ["boss@example.com", "staff@example.com"]


def test_staff_can_view_but_not_manage(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss2@example.com")
    staff = make_client()
    signup(staff, "worker@example.com")
    member = add_member(owner, "worker@example.com")

    # Staff signed up before being added: they switch into the business.
    org_id = me(owner)["organization"]["id"]
    switched = staff.post("/api/v1/auth/switch-organization", json={"organization_id": org_id})
    assert switched.status_code == 200
    assert switched.json()["data"]["organization"]["role"] == "STAFF"

    assert staff.get(CURRENT).status_code == 200
    assert staff.get(MEMBERS).status_code == 200

    denied = [
        staff.patch(CURRENT, json={"name": "Hijacked"}),
        staff.post(MEMBERS, json={"email": "boss2@example.com"}),
        staff.patch(f"{MEMBERS}/{member['id']}", json={"role": "OWNER"}),
        staff.delete(f"{MEMBERS}/{member['id']}"),
        staff.get(f"{CURRENT}/activity"),
    ]
    for response in denied:
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "PERMISSION_DENIED"


def test_role_change_takes_effect_immediately(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss3@example.com")
    staff = make_client()
    signup(staff, "promoted@example.com")
    member = add_member(owner, "promoted@example.com")
    staff.post(
        "/api/v1/auth/switch-organization",
        json={"organization_id": me(owner)["organization"]["id"]},
    )
    assert staff.patch(CURRENT, json={"city": "Delhi"}).status_code == 403

    owner.patch(f"{MEMBERS}/{member['id']}", json={"role": "OWNER"})

    assert staff.patch(CURRENT, json={"city": "Delhi"}).status_code == 200


def test_cannot_remove_or_demote_last_owner(client: TestClient) -> None:
    owner_with_business(client, "solo@example.com")
    owner_member = client.get(MEMBERS).json()["data"][0]

    demote = client.patch(f"{MEMBERS}/{owner_member['id']}", json={"role": "STAFF"})
    remove = client.delete(f"{MEMBERS}/{owner_member['id']}")

    assert demote.status_code == remove.status_code == 409
    assert demote.json()["error"]["code"] == "LAST_OWNER"


def test_removed_member_loses_access_immediately(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss4@example.com")
    staff = make_client()
    signup(staff, "leaver@example.com")
    member = add_member(owner, "leaver@example.com")
    staff.post(
        "/api/v1/auth/switch-organization",
        json={"organization_id": me(owner)["organization"]["id"]},
    )
    assert staff.get(CURRENT).status_code == 200

    assert owner.delete(f"{MEMBERS}/{member['id']}").status_code == 200

    response = staff.get(CURRENT)
    assert response.status_code == 403
    assert me(staff)["organization"] is None


def test_user_can_switch_between_own_businesses(client: TestClient) -> None:
    signup(client, "multi@example.com")
    first = create_business(client, "First Shop")
    second = create_business(client, "Second Shop")
    assert me(client)["organization"]["id"] == second["id"]

    response = client.post(
        "/api/v1/auth/switch-organization", json={"organization_id": first["id"]}
    )
    assert response.status_code == 200
    assert client.get(CURRENT).json()["data"]["name"] == "First Shop"
    assert len(me(client)["memberships"]) == 2


def test_owner_sees_activity_log(client: TestClient) -> None:
    owner_with_business(client, "activity@example.com")
    client.patch(CURRENT, json={"city": "Pune"})

    response = client.get(f"{CURRENT}/activity")
    assert response.status_code == 200
    actions = [entry["action"] for entry in response.json()["data"]]
    assert "organization.created" in actions
    assert "organization.updated" in actions
