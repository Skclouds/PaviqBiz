"""Periodic tasks run by the worker.

Each task is claimed with one atomic UPDATE on `scheduled_runs`, so it runs once per interval
however many workers there are and however often they restart. A task that fails is logged and
recorded (last_status / last_error) and simply runs again at its next slot.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import or_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.jobs.queue import recover_stale
from app.maintenance.cleanup import run_cleanup
from app.models.job import ScheduledRun
from app.services.billing_service import run_lifecycle
from app.services.collection_service import dispatch_promise_alerts
from app.services.notification_service import dispatch_all_due_reminders

logger = logging.getLogger("app.worker")


@dataclass(frozen=True)
class Periodic:
    name: str
    run: Callable[[Session, datetime], object]
    every: timedelta | None = None
    daily_at: time | None = None  # local time in BUSINESS_TIMEZONE

    def threshold(self, now: datetime) -> datetime:
        """A run at or before this moment means the task is due again."""
        if self.every is not None:
            return now - self.every
        if self.daily_at is None:  # pragma: no cover (every Periodic sets one)
            raise ValueError(f"{self.name}: set `every` or `daily_at`")
        zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
        local = now.astimezone(zone)
        slot = datetime.combine(local.date(), self.daily_at, tzinfo=zone)
        if local < slot:
            slot -= timedelta(days=1)  # today's slot hasn't come yet: yesterday's counts
        return slot - timedelta(microseconds=1)


PERIODIC: list[Periodic] = [
    Periodic("task_reminders", dispatch_all_due_reminders, every=timedelta(minutes=1)),
    Periodic("recover_stale_jobs", lambda db, now: recover_stale(db), every=timedelta(minutes=5)),
    Periodic("daily_cleanup", lambda db, now: run_cleanup(db), daily_at=time(3, 0)),
    # Promises to pay due today / missed (Phase 15): in-app alerts at the start of the day.
    Periodic("promise_alerts", dispatch_promise_alerts, daily_at=time(9, 30)),
    # Plans (Phase 19): start paid periods, end trials/periods, renewal reminders.
    Periodic("billing_lifecycle", run_lifecycle, every=timedelta(minutes=15)),
]


def claim(db: Session, task: Periodic, now: datetime) -> bool:
    """True if this worker should run `task` now (and records that it did)."""
    db.execute(insert(ScheduledRun).values(name=task.name).on_conflict_do_nothing())
    claimed = db.scalar(
        update(ScheduledRun)
        .where(
            ScheduledRun.name == task.name,
            or_(
                ScheduledRun.last_run_at.is_(None),
                ScheduledRun.last_run_at <= task.threshold(now),
            ),
        )
        .values(last_run_at=now)
        .returning(ScheduledRun.name)
    )
    db.commit()
    return claimed is not None


def run_due(db: Session, now: datetime, tasks: list[Periodic] | None = None) -> list[str]:
    """Runs whichever periodic tasks are due. Returns their names."""
    ran = []
    for task in tasks or PERIODIC:
        if not claim(db, task, now):
            continue
        status, error = "OK", None
        try:
            result = task.run(db, now)
            db.commit()
            logger.info("periodic_ok", extra={"task": task.name, "result": str(result)[:200]})
        except Exception as exc:
            db.rollback()
            status, error = "FAILED", f"{type(exc).__name__}: {exc}"[:500]
            logger.exception("periodic_failed", extra={"task": task.name})
        db.execute(
            update(ScheduledRun)
            .where(ScheduledRun.name == task.name)
            .values(last_status=status, last_error=error)
        )
        db.commit()
        ran.append(task.name)
    return ran
