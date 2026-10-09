"""Background work (Phase 16): a job queue, periodic-task bookkeeping and worker heartbeats, all
in PostgreSQL (no Redis): reliable, transactional with the data it acts on, and one less service.
"""

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import DateTime, Enum, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import UUIDPrimaryKeyMixin, utc_now


class JobStatus(StrEnum):
    QUEUED = "QUEUED"  # waiting for run_at
    RUNNING = "RUNNING"  # claimed by a worker
    SUCCEEDED = "SUCCEEDED"
    DEAD = "DEAD"  # failed max_attempts times; needs a person to look


class Job(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "jobs"
    __table_args__ = (
        # What workers poll: queued jobs that are due, oldest first.
        Index("ix_jobs_due", "run_at", postgresql_where=text("status = 'QUEUED'")),
        Index("ix_jobs_status_finished", "status", "finished_at"),
        # At most one unfinished job per dedupe key (e.g. one retry per user's confirmation email).
        Index(
            "uq_jobs_open_dedupe_key",
            "dedupe_key",
            unique=True,
            postgresql_where=text("dedupe_key IS NOT NULL AND status IN ('QUEUED', 'RUNNING')"),
        ),
    )

    kind: Mapped[str] = mapped_column(String(60))  # handler name, e.g. "email.task_reminder"
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)  # ids only, no secrets
    status: Mapped[JobStatus] = mapped_column(
        Enum(JobStatus, native_enum=False, length=10, create_constraint=False),
        default=JobStatus.QUEUED,
    )
    run_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=5)
    last_error: Mapped[str | None] = mapped_column(String(500))
    dedupe_key: Mapped[str | None] = mapped_column(String(200))
    locked_by: Mapped[str | None] = mapped_column(String(100))
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ScheduledRun(Base):
    """When each periodic task last ran, so restarts or several workers never double-run it."""

    __tablename__ = "scheduled_runs"

    name: Mapped[str] = mapped_column(String(60), primary_key=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(String(10))  # "OK" / "FAILED"
    last_error: Mapped[str | None] = mapped_column(String(500))


class WorkerHeartbeat(Base):
    """Each running worker updates its row every few seconds (monitoring: is a worker alive?)."""

    __tablename__ = "worker_heartbeats"

    worker_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    jobs_done: Mapped[int] = mapped_column(Integer, default=0)
