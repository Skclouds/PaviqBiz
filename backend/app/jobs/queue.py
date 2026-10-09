"""The job queue: enqueue, claim, finish, retry.

Claiming uses `SELECT … FOR UPDATE SKIP LOCKED`: any number of workers can poll at once and each
job goes to exactly one of them. A job that fails is retried with exponential backoff
(1, 2, 4, 8… minutes, at most 1 hour apart) until `max_attempts`, then marked DEAD for a person to
look at. A worker that dies mid-job leaves it RUNNING; `recover_stale` puts it back in the queue.
"""

import socket
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.base import utc_now
from app.models.job import Job, JobStatus

STALE_AFTER = timedelta(minutes=10)
MAX_BACKOFF = timedelta(hours=1)


class RetryLater(Exception):
    """Raised by a handler for an expected, temporary failure (e.g. email provider down)."""


def enqueue(
    db: Session,
    kind: str,
    payload: dict[str, Any] | None = None,
    *,
    run_at: datetime | None = None,
    dedupe_key: str | None = None,
    max_attempts: int = 5,
) -> bool:
    """Adds a job (in the caller's transaction, so it only exists if their work commits).
    With `dedupe_key`, does nothing if an unfinished job with that key exists. Returns whether
    a job was added. Payloads hold ids, never secrets: they're stored as plain JSON."""
    stmt = (
        insert(Job)
        .values(
            id=uuid.uuid4(),
            kind=kind,
            payload=payload or {},
            status=JobStatus.QUEUED,
            run_at=run_at or utc_now(),
            attempts=0,
            max_attempts=max_attempts,
            dedupe_key=dedupe_key,
            created_at=utc_now(),
        )
        .on_conflict_do_nothing(
            index_elements=["dedupe_key"],
            index_where=Job.dedupe_key.is_not(None) & Job.status.in_(["QUEUED", "RUNNING"]),
        )
        .returning(Job.id)
    )
    return db.scalar(stmt) is not None


def worker_name() -> str:
    return f"{socket.gethostname()}:{uuid.uuid4().hex[:8]}"


def claim(db: Session, worker_id: str, limit: int = 10) -> list[Job]:
    """Takes up to `limit` due jobs for this worker and commits, so they're visibly RUNNING."""
    now = utc_now()
    due = (
        select(Job.id)
        .where(Job.status == JobStatus.QUEUED, Job.run_at <= now)
        .order_by(Job.run_at)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    ids = db.scalars(
        update(Job)
        .where(Job.id.in_(due.scalar_subquery()))
        .values(
            status=JobStatus.RUNNING,
            locked_by=worker_id,
            locked_at=now,
            attempts=Job.attempts + 1,
        )
        .returning(Job.id)
        .execution_options(synchronize_session=False)
    ).all()
    db.commit()
    if not ids:
        return []
    # populate_existing: the UPDATE above bypassed the session, so any copy already loaded in it
    # is stale (status QUEUED, old attempts). Reload from the database.
    return list(
        db.scalars(
            select(Job)
            .where(Job.id.in_(ids))
            .order_by(Job.run_at)
            .execution_options(populate_existing=True)
        )
    )


def succeed(db: Session, job: Job) -> None:
    job.status = JobStatus.SUCCEEDED
    job.finished_at = utc_now()
    job.locked_by = job.locked_at = None
    job.last_error = None
    db.commit()


def fail(db: Session, job: Job, error: str) -> None:
    """Schedules a retry with backoff, or gives up (DEAD) after max_attempts."""
    job.last_error = error[:500]
    job.locked_by = job.locked_at = None
    if job.attempts >= job.max_attempts:
        job.status = JobStatus.DEAD
        job.finished_at = utc_now()
    else:
        job.status = JobStatus.QUEUED
        job.run_at = utc_now() + backoff(job.attempts)
    db.commit()


def backoff(attempts: int) -> timedelta:
    """1, 2, 4, 8, 16, 32 minutes… capped at an hour."""
    return min(timedelta(minutes=2 ** max(attempts - 1, 0)), MAX_BACKOFF)


def recover_stale(db: Session) -> int:
    """Jobs left RUNNING by a worker that crashed or was killed go back in the queue."""
    ids = db.scalars(
        update(Job)
        .where(Job.status == JobStatus.RUNNING, Job.locked_at < utc_now() - STALE_AFTER)
        .values(status=JobStatus.QUEUED, locked_by=None, locked_at=None, run_at=utc_now())
        .returning(Job.id)
        .execution_options(synchronize_session=False)
    ).all()
    db.commit()
    return len(ids)


@dataclass(frozen=True)
class QueueStats:
    queued: int
    due: int
    running: int
    dead: int
    oldest_due_seconds: int | None


def stats(db: Session) -> QueueStats:
    now = utc_now()
    counts = dict(db.execute(select(Job.status, func.count()).group_by(Job.status)).all())
    due = db.execute(
        select(func.count(), func.min(Job.run_at)).where(
            Job.status == JobStatus.QUEUED, Job.run_at <= now
        )
    ).one()
    oldest = int((now - due[1]).total_seconds()) if due[1] else None
    return QueueStats(
        queued=counts.get(JobStatus.QUEUED, 0),
        due=int(due[0]),
        running=counts.get(JobStatus.RUNNING, 0),
        dead=counts.get(JobStatus.DEAD, 0),
        oldest_due_seconds=oldest,
    )
