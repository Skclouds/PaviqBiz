import uuid
from collections.abc import Callable, Iterator
from contextlib import nullcontext
from datetime import UTC, datetime, time, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, select, update
from sqlalchemy.orm import Session

from app.jobs import queue, schedule
from app.jobs.handlers import HANDLERS
from app.mail.backends import memory_backend
from app.models.base import utc_now
from app.models.job import Job, JobStatus, ScheduledRun
from app.worker import heartbeat, process, run_once
from tests.helpers import (
    emails_to,
    join_as_staff,
    owner_with_business,
    signup,
    verify_email,
)

WORKER = "test-worker"


def sessions(db: Session) -> Callable[[], Any]:
    """run_once's session factory, sharing the test's (rolled-back) session."""
    return lambda: nullcontext(db)


def make_job(db: Session, kind: str = "test.ok", **fields: Any) -> Job:
    queue.enqueue(db, kind, fields.pop("payload", {}), **fields)
    db.commit()
    job = db.scalars(select(Job).order_by(Job.created_at.desc())).first()
    assert job is not None
    return job


@pytest.fixture
def fake_handlers(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def ok(db: Session, payload: dict[str, Any]) -> None:
        calls.append(payload)

    def boom(db: Session, payload: dict[str, Any]) -> None:
        raise queue.RetryLater("provider down")

    monkeypatch.setitem(HANDLERS, "test.ok", ok)
    monkeypatch.setitem(HANDLERS, "test.boom", boom)
    return calls


# ---- the queue ------------------------------------------------------------------------------


def test_jobs_run_once_and_succeed(db_session: Session, fake_handlers: list[Any]) -> None:
    make_job(db_session, payload={"n": 1})
    assert run_once(sessions(db_session), WORKER) == 1
    assert fake_handlers == [{"n": 1}]
    job = db_session.scalars(select(Job).where(Job.kind == "test.ok")).one()
    assert (job.status, job.attempts, job.locked_by) == (JobStatus.SUCCEEDED, 1, None)
    assert run_once(sessions(db_session), WORKER) == 0  # nothing left


def test_future_jobs_wait(db_session: Session, fake_handlers: list[Any]) -> None:
    make_job(db_session, run_at=utc_now() + timedelta(minutes=5))
    assert run_once(sessions(db_session), WORKER) == 0
    assert fake_handlers == []


def test_failures_back_off_then_die(db_session: Session, fake_handlers: list[Any]) -> None:
    job = make_job(db_session, "test.boom", max_attempts=3)
    for attempt in (1, 2, 3):
        db_session.execute(update(Job).where(Job.id == job.id).values(run_at=utc_now()))
        assert run_once(sessions(db_session), WORKER) == 1
        db_session.refresh(job)
        assert job.attempts == attempt
        assert job.last_error == "RetryLater: provider down"
        if attempt < 3:
            assert job.status == JobStatus.QUEUED
            delay = job.run_at - utc_now()
            assert timedelta(minutes=2 ** (attempt - 1)) - timedelta(seconds=5) < delay
    assert job.status == JobStatus.DEAD and job.finished_at is not None


def test_backoff_is_capped() -> None:
    assert [queue.backoff(n).total_seconds() / 60 for n in (1, 2, 3, 4)] == [1, 2, 4, 8]
    assert queue.backoff(12) == timedelta(hours=1)


def test_unknown_job_kinds_are_not_silently_dropped(db_session: Session) -> None:
    job = make_job(db_session, "no.such.kind", max_attempts=1)
    run_once(sessions(db_session), WORKER)
    db_session.refresh(job)
    assert job.status == JobStatus.DEAD
    assert job.last_error == "LookupError: No handler for job kind 'no.such.kind'"


def test_dedupe_key_allows_one_unfinished_job(
    db_session: Session, fake_handlers: list[Any]
) -> None:
    assert queue.enqueue(db_session, "test.ok", dedupe_key="same")
    assert not queue.enqueue(db_session, "test.ok", dedupe_key="same")
    db_session.commit()
    run_once(sessions(db_session), WORKER)
    assert queue.enqueue(db_session, "test.ok", dedupe_key="same")  # finished: a new one is fine


def test_stale_running_jobs_are_recovered(db_session: Session) -> None:
    job = make_job(db_session)
    db_session.execute(
        update(Job)
        .where(Job.id == job.id)
        .values(
            status=JobStatus.RUNNING,
            locked_by="dead-worker",
            locked_at=utc_now() - timedelta(hours=1),
        )
    )
    assert queue.recover_stale(db_session) == 1
    db_session.refresh(job)
    assert (job.status, job.locked_by) == (JobStatus.QUEUED, None)


@pytest.fixture
def committed_jobs(db_engine: Engine) -> Iterator[list[uuid.UUID]]:
    """Real, committed jobs (SKIP LOCKED needs separate connections); removed afterwards."""
    ids: list[uuid.UUID] = []
    with Session(db_engine) as db:
        for _ in range(4):
            queue.enqueue(db, "test.concurrent")
        db.commit()
        ids = list(db.scalars(select(Job.id).where(Job.kind == "test.concurrent")))
    yield ids
    with Session(db_engine) as db:
        db.execute(delete(Job).where(Job.kind == "test.concurrent"))
        db.commit()


def test_two_workers_never_get_the_same_job(
    db_engine: Engine, committed_jobs: list[uuid.UUID]
) -> None:
    with Session(db_engine) as first, Session(db_engine) as second:
        # Worker 1 is mid-claim (rows locked, not committed) when worker 2 polls.
        due = (
            select(Job.id)
            .where(Job.kind == "test.concurrent")
            .limit(2)
            .with_for_update(skip_locked=True)
        )
        locked_by_first = set(first.scalars(due))
        got_second = {
            j.id for j in queue.claim(second, "worker-2", limit=10) if j.kind == "test.concurrent"
        }
        first.rollback()
    assert len(locked_by_first) == 2
    assert got_second == set(committed_jobs) - locked_by_first


# ---- periodic tasks -------------------------------------------------------------------------


def test_periodic_tasks_run_once_per_interval(db_session: Session) -> None:
    calls: list[datetime] = []
    task = schedule.Periodic(
        "test_every", lambda db, now: calls.append(now), every=timedelta(minutes=1)
    )
    start = datetime(2026, 10, 9, 10, 0, tzinfo=UTC)
    assert schedule.run_due(db_session, start, [task]) == ["test_every"]
    assert schedule.run_due(db_session, start + timedelta(seconds=30), [task]) == []
    assert schedule.run_due(db_session, start + timedelta(minutes=1), [task]) == ["test_every"]
    assert len(calls) == 2
    row = db_session.get(ScheduledRun, "test_every")
    assert row is not None and row.last_status == "OK"


def test_daily_tasks_run_at_their_local_time(db_session: Session) -> None:
    task = schedule.Periodic("test_daily", lambda db, now: None, daily_at=time(3, 0))
    ist_0230 = datetime(2026, 10, 9, 21, 0, tzinfo=UTC)  # 02:30 IST on the 10th
    assert schedule.run_due(db_session, ist_0230, [task]) == ["test_daily"]  # first run ever
    assert schedule.run_due(db_session, ist_0230 + timedelta(minutes=20), [task]) == []
    ist_0301 = ist_0230 + timedelta(minutes=31)  # 03:01 IST: today's slot
    assert schedule.run_due(db_session, ist_0301, [task]) == ["test_daily"]
    assert schedule.run_due(db_session, ist_0301 + timedelta(hours=12), [task]) == []


def test_a_failing_periodic_task_is_recorded_and_retried(db_session: Session) -> None:
    def broken(db: Session, now: datetime) -> None:
        raise RuntimeError("nope")

    task = schedule.Periodic("test_broken", broken, every=timedelta(minutes=1))
    now = utc_now()
    schedule.run_due(db_session, now, [task])
    row = db_session.get(ScheduledRun, "test_broken")
    assert row is not None and (row.last_status, row.last_error) == ("FAILED", "RuntimeError: nope")
    assert schedule.run_due(db_session, now + timedelta(minutes=1), [task]) == ["test_broken"]


# ---- task reminders, now delivered by the worker -------------------------------------------


def set_reminder(client: TestClient, db: Session, **task: Any) -> dict[str, Any]:
    created: dict[str, Any] = client.post(
        "/api/v1/tasks", json={"title": "Call Amit", **task}
    ).json()["data"]
    from app.models.task import Task

    db.execute(
        update(Task)
        .where(Task.id == uuid.UUID(created["id"]))
        .values(remind_at=utc_now() - timedelta(minutes=1))
    )
    return created


def test_reminders_fire_with_nobody_online(
    make_client: Callable[[], TestClient], db_session: Session
) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    verify_email(staff, "staff@example.com")
    staff_id = staff.get("/api/v1/auth/me").json()["data"]["user"]["id"]
    set_reminder(owner, db_session, assignee_id=staff_id, due_date="2026-10-12")

    # The worker's pass: periodic reminder dispatch, then the queued email.
    run_once(sessions(db_session), WORKER)
    run_once(sessions(db_session), WORKER)

    [email] = [e for e in emails_to("staff@example.com") if e.template == "task_reminder"]
    assert email.subject == "Reminder: Call Amit"
    assert "in Sharma Traders: Call Amit. It's due 12 Oct 2026." in email.text
    assert "http://localhost:3000/tasks?task=" in email.text
    notes = staff.get("/api/v1/notifications").json()["data"]
    assert [n["title"] for n in notes if n["kind"] == "TASK_REMINDER"] == ["Reminder: Call Amit"]

    run_once(sessions(db_session), WORKER)  # fires exactly once
    assert len([e for e in emails_to("staff@example.com") if e.template == "task_reminder"]) == 1


def test_no_reminder_email_for_unconfirmed_or_finished(
    client: TestClient, db_session: Session
) -> None:
    owner_with_business(client, "boss@example.com")  # email not confirmed
    set_reminder(client, db_session)
    run_once(sessions(db_session), WORKER)
    run_once(sessions(db_session), WORKER)
    assert [e for e in emails_to("boss@example.com") if e.template == "task_reminder"] == []
    # The in-app notification still arrives.
    notes = client.get("/api/v1/notifications").json()["data"]
    assert [n["kind"] for n in notes] == ["TASK_REMINDER"]


# ---- failed emails are retried automatically ----------------------------------------------


def due_now(db: Session) -> None:
    db.execute(update(Job).where(Job.status == JobStatus.QUEUED).values(run_at=utc_now()))


def test_failed_confirmation_email_is_retried_with_a_fresh_link(
    client: TestClient, db_session: Session
) -> None:
    memory_backend.fail_next = 1
    signup(client, "priya@example.com")
    assert emails_to("priya@example.com") == []
    job = db_session.scalars(select(Job).where(Job.kind == "email.verify")).one()
    assert job.run_at > utc_now()  # a minute from now, not hammering the provider

    due_now(db_session)
    run_once(sessions(db_session), WORKER)
    [email] = emails_to("priya@example.com")
    assert email.template == "verify_email"
    verify_email(client, "priya@example.com")  # the retried link works
    db_session.refresh(job)
    assert job.status == JobStatus.SUCCEEDED


def test_retries_back_off_while_the_provider_is_down(
    client: TestClient, db_session: Session
) -> None:
    memory_backend.fail_next = 3
    signup(client, "priya@example.com")
    job = db_session.scalars(select(Job).where(Job.kind == "email.verify")).one()
    for _ in range(2):
        due_now(db_session)
        run_once(sessions(db_session), WORKER)
    db_session.refresh(job)
    assert (job.status, job.attempts) == (JobStatus.QUEUED, 2)
    due_now(db_session)
    run_once(sessions(db_session), WORKER)
    db_session.refresh(job)
    assert job.status == JobStatus.SUCCEEDED
    assert len(emails_to("priya@example.com")) == 1


def test_no_retry_once_the_email_is_confirmed(client: TestClient, db_session: Session) -> None:
    memory_backend.fail_next = 1
    signup(client, "priya@example.com")
    client.post("/api/v1/auth/verify-email/resend")  # works this time
    verify_email(client, "priya@example.com")
    due_now(db_session)
    run_once(sessions(db_session), WORKER)
    assert [e.template for e in emails_to("priya@example.com")] == ["verify_email"]


def test_failed_invitation_is_retried(client: TestClient, db_session: Session) -> None:
    owner_with_business(client, "boss@example.com")
    verify_email(client, "boss@example.com")
    memory_backend.fail_next = 1
    response = client.post(
        "/api/v1/organizations/current/invitations", json={"email": "anil@example.com"}
    )
    assert "We'll keep trying automatically" in response.json()["message"]
    due_now(db_session)
    run_once(sessions(db_session), WORKER)
    [email] = emails_to("anil@example.com")
    assert email.template == "invitation"
    pending = client.get("/api/v1/organizations/current/invitations").json()["data"]
    assert pending[0]["email_status"] == "SENT"


def test_cancelled_invitation_is_not_retried(client: TestClient, db_session: Session) -> None:
    owner_with_business(client, "boss@example.com")
    verify_email(client, "boss@example.com")
    memory_backend.fail_next = 1
    invitation = client.post(
        "/api/v1/organizations/current/invitations", json={"email": "anil@example.com"}
    ).json()["data"]
    client.delete(f"/api/v1/organizations/current/invitations/{invitation['id']}")
    due_now(db_session)
    run_once(sessions(db_session), WORKER)
    assert emails_to("anil@example.com") == []


# ---- health -------------------------------------------------------------------------------


def test_worker_health(client: TestClient, db_session: Session) -> None:
    missing = client.get("/worker-health")
    assert (missing.status_code, missing.json()["status"]) == (503, "missing")
    heartbeat(db_session, WORKER, utc_now(), 0)
    ok = client.get("/worker-health")
    assert ok.status_code == 200
    assert ok.json() == {"status": "ok", "last_seen_seconds_ago": 0, "jobs_due": 0, "jobs_dead": 0}


def test_process_handles_a_crashing_handler(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def crash(db: Session, payload: dict[str, Any]) -> None:
        raise ValueError("bug")

    monkeypatch.setitem(HANDLERS, "test.crash", crash)
    job = make_job(db_session, "test.crash")
    claimed = queue.claim(db_session, WORKER)
    assert [j.id for j in claimed] == [job.id]
    assert process(db_session, job.id) is False
    db_session.refresh(job)
    assert (job.status, job.last_error) == (JobStatus.QUEUED, "ValueError: bug")
