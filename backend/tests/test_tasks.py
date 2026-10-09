from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from tests.helpers import create_customer, join_as_staff, me, owner_with_business

TASKS = "/api/v1/tasks"
NOTIFICATIONS = "/api/v1/notifications"


def add_task(client: TestClient, title: str = "Call supplier", **fields: Any) -> dict[str, Any]:
    response = client.post(TASKS, json={"title": title, **fields})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def iso(moment: datetime) -> str:
    return moment.isoformat()


def unread(client: TestClient) -> int:
    count: int = client.get(f"{NOTIFICATIONS}/unread-count").json()["data"]["count"]
    return count


@pytest.fixture
def team(make_client: Callable[[], TestClient]) -> tuple[TestClient, TestClient, str]:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    staff_id: str = me(staff)["user"]["id"]
    return owner, staff, staff_id


def test_create_task_with_defaults(client: TestClient) -> None:
    owner_with_business(client, "owner@example.com")
    task = add_task(client, "  Order   stock ")
    assert (task["title"], task["status"], task["priority"]) == ("Order stock", "TODO", "MEDIUM")
    assert task["assignee"] is None and task["is_overdue"] is False
    assert task["created_by"]["full_name"] == "Test User"
    assert (task["can_edit"], task["can_delete"]) == (True, True)


def test_validation(team: tuple[TestClient, TestClient, str]) -> None:
    owner, _, _ = team
    assert owner.post(TASKS, json={"title": "   "}).status_code == 422
    assert owner.post(TASKS, json={"title": "X", "priority": "CRITICAL"}).status_code == 422
    naive = owner.post(TASKS, json={"title": "X", "remind_at": "2030-01-01T10:00:00"})
    assert naive.status_code == 422  # timezone required
    past = owner.post(
        TASKS, json={"title": "X", "remind_at": iso(datetime.now(UTC) - timedelta(hours=1))}
    )
    assert past.json()["error"]["details"] == [
        {"field": "remind_at", "message": "Choose a time in the future"}
    ]
    stranger = owner.post(
        TASKS, json={"title": "X", "assignee_id": "00000000-0000-0000-0000-000000000000"}
    )
    assert stranger.json()["error"]["details"] == [
        {"field": "assignee_id", "message": "Not a member of this business"}
    ]


def test_assigning_notifies_the_assignee(team: tuple[TestClient, TestClient, str]) -> None:
    owner, staff, staff_id = team
    customer = create_customer(owner, name="Sharma Traders")
    task = add_task(
        owner,
        "Collect payment",
        assignee_id=staff_id,
        customer_id=customer["id"],
        due_date=str(business_today()),
        priority="HIGH",
    )
    assert task["assignee"]["id"] == staff_id
    assert task["customer"]["name"] == "Sharma Traders"

    assert unread(staff) == 1
    assert unread(owner) == 0  # assigning to someone else doesn't notify yourself
    note = staff.get(NOTIFICATIONS).json()["data"][0]
    assert note["kind"] == "TASK_ASSIGNED"
    assert note["title"] == "Test User assigned you: Collect payment"
    assert note["link"] == f"/tasks?task={task['id']}"

    assert staff.post(f"{NOTIFICATIONS}/{note['id']}/read").json()["data"]["is_read"] is True
    assert unread(staff) == 0


def test_reminders_fire_once_and_rearm(team: tuple[TestClient, TestClient, str]) -> None:
    owner, staff, staff_id = team
    soon = datetime.now(UTC) - timedelta(minutes=1)  # inside the grace window = already due
    task = add_task(owner, "Pay electricity bill", assignee_id=staff_id, remind_at=iso(soon))
    later = add_task(owner, "Later", remind_at=iso(datetime.now(UTC) + timedelta(days=1)))

    staff.post(f"{NOTIFICATIONS}/read-all")  # clear the assignment notification
    assert unread(owner) == 0  # owner's poll dispatches the business's due reminders...
    assert unread(staff) == 1  # ...which go to the assignee
    assert unread(staff) == 1  # polling again never duplicates
    reminder = staff.get(NOTIFICATIONS, params={"unread_only": True}).json()["data"][0]
    assert (reminder["kind"], reminder["title"]) == (
        "TASK_REMINDER",
        "Reminder: Pay electricity bill",
    )

    # Moving the reminder re-arms it.
    owner.patch(f"{TASKS}/{task['id']}", json={"remind_at": iso(datetime.now(UTC))})
    assert unread(staff) == 2
    # Unassigned tasks remind their creator; future reminders don't fire yet.
    assert owner.get(f"{TASKS}/{later['id']}").json()["data"]["reminded_at"] is None


def test_completed_tasks_dont_remind(client: TestClient) -> None:
    owner_with_business(client, "owner@example.com")
    task = add_task(client, "Done already", remind_at=iso(datetime.now(UTC)))
    client.patch(f"{TASKS}/{task['id']}", json={"status": "DONE"})
    assert unread(client) == 0


def test_status_changes_and_completion(client: TestClient) -> None:
    owner_with_business(client, "owner@example.com")
    task = add_task(client)
    url = f"{TASKS}/{task['id']}"

    done = client.patch(url, json={"status": "DONE"}).json()["data"]
    assert done["completed_at"] is not None
    reopened = client.patch(url, json={"status": "IN_PROGRESS"}).json()["data"]
    assert reopened["completed_at"] is None

    cleared = client.patch(url, json={"due_date": str(business_today()), "title": None}).json()[
        "data"
    ]
    assert cleared["title"] == "Call supplier"  # null title = unchanged
    assert client.patch(url, json={"due_date": None}).json()["data"]["due_date"] is None

    actions = [
        e["action"] for e in client.get("/api/v1/organizations/current/activity").json()["data"]
    ]
    assert {"task.created", "task.completed", "task.reopened", "task.updated"} <= set(actions)


def test_list_filters_and_summary(team: tuple[TestClient, TestClient, str]) -> None:
    owner, staff, staff_id = team
    today = business_today()
    add_task(owner, "Overdue mine", assignee_id=staff_id, due_date=str(today - timedelta(days=2)))
    add_task(owner, "Today mine", assignee_id=staff_id, due_date=str(today), priority="HIGH")
    add_task(owner, "Next week", due_date=str(today + timedelta(days=5)), priority="LOW")
    add_task(owner, "Someday")
    done = add_task(owner, "Finished", due_date=str(today - timedelta(days=9)))
    owner.patch(f"{TASKS}/{done['id']}", json={"status": "DONE"})

    def titles(client: TestClient = owner, **params: Any) -> list[str]:
        return [t["title"] for t in client.get(TASKS, params=params).json()["data"]]

    assert titles() == [
        "Overdue mine",
        "Today mine",
        "Next week",
        "Someday",
    ]  # due soonest, undated last
    assert titles(status="done") == ["Finished"]
    assert titles(client=staff, assignee="me") == ["Overdue mine", "Today mine"]
    assert titles(assignee="unassigned") == ["Next week", "Someday"]
    assert titles(due="overdue") == ["Overdue mine"]
    assert titles(due="today") == ["Today mine"]
    assert titles(due="week") == ["Today mine", "Next week"]
    assert titles(due="none") == ["Someday"]
    assert titles(sort="priority")[0] == "Today mine"
    assert titles(q="week") == ["Next week"]

    overdue = owner.get(TASKS, params={"due": "overdue"}).json()["data"][0]
    assert overdue["is_overdue"] is True

    assert staff.get(f"{TASKS}/summary").json()["data"] == {
        "open": 4,
        "overdue": 1,
        "due_today": 1,
        "mine_open": 2,
        "mine_overdue": 1,
        "mine_due_today": 1,
    }


def test_staff_permissions(team: tuple[TestClient, TestClient, str]) -> None:
    owner, staff, staff_id = team
    owners_task = add_task(owner, "Owner's own task")
    assigned = add_task(owner, "For staff", assignee_id=staff_id)
    own = add_task(staff, "Staff's own task")

    listed = {t["title"]: t for t in staff.get(TASKS).json()["data"]}
    assert len(listed) == 3  # everyone sees all tasks
    assert (listed["Owner's own task"]["can_edit"], listed["Owner's own task"]["can_delete"]) == (
        False,
        False,
    )
    assert (listed["For staff"]["can_edit"], listed["For staff"]["can_delete"]) == (True, False)
    assert (listed["Staff's own task"]["can_edit"], listed["Staff's own task"]["can_delete"]) == (
        True,
        True,
    )

    assert staff.patch(f"{TASKS}/{owners_task['id']}", json={"status": "DONE"}).status_code == 403
    assert staff.delete(f"{TASKS}/{owners_task['id']}").status_code == 403
    assert staff.patch(f"{TASKS}/{assigned['id']}", json={"status": "DONE"}).status_code == 200
    assert staff.delete(f"{TASKS}/{assigned['id']}").status_code == 403
    assert staff.delete(f"{TASKS}/{own['id']}").status_code == 200
    # Owners can change anything.
    assert owner.delete(f"{TASKS}/{assigned['id']}").status_code == 200


def test_notifications_are_private(team: tuple[TestClient, TestClient, str]) -> None:
    owner, staff, staff_id = team
    add_task(owner, "For staff", assignee_id=staff_id)
    note_id = staff.get(NOTIFICATIONS).json()["data"][0]["id"]
    # The owner can't read or mark the staff member's notification.
    assert owner.post(f"{NOTIFICATIONS}/{note_id}/read").status_code == 404
    assert owner.get(NOTIFICATIONS).json()["data"] == []
