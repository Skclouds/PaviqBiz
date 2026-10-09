"""The background worker: runs queued jobs and periodic tasks.

    python -m app.worker           # run forever (the `worker` container)
    python -m app.worker --once    # one pass, then exit (handy for debugging)
    python -m app.worker status    # queue counts, periodic tasks, live workers
    python -m app.worker check     # exit 0 if a worker was seen in the last 2 minutes (healthcheck)

One process is plenty for this scale; several can run safely side by side (jobs are claimed with
SKIP LOCKED, periodic tasks with an atomic UPDATE). Stops cleanly on SIGTERM / Ctrl+C, finishing
the job in hand.
"""

import logging
import signal
import sys
import time
import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime, timedelta
from types import FrameType

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.logging import configure_logging
from app.jobs import queue
from app.models.base import utc_now
from app.models.job import Job, ScheduledRun, WorkerHeartbeat

logger = logging.getLogger("app.worker")

HEARTBEAT_EVERY = timedelta(seconds=15)
ALIVE_WITHIN = timedelta(minutes=2)

SessionFactory = Callable[[], AbstractContextManager[Session]]


def process(db: Session, job_id: uuid.UUID) -> bool:
    """Runs one claimed job. Returns True if it succeeded."""
    job = db.get(Job, job_id, populate_existing=True)
    if job is None:  # pragma: no cover (claimed rows don't vanish)
        return False
    from app.jobs.handlers import HANDLERS  # heavy (every feature's services): load on use

    handler = HANDLERS.get(job.kind)
    started = time.perf_counter()
    try:
        if handler is None:
            raise LookupError(f"No handler for job kind {job.kind!r}")
        handler(db, dict(job.payload))
    except Exception as exc:
        db.rollback()
        job = db.get(Job, job_id, populate_existing=True)
        if job is None:  # pragma: no cover
            return False
        error = f"{type(exc).__name__}: {exc}"
        queue.fail(db, job, error)
        level = logging.ERROR if job.status == "DEAD" else logging.WARNING
        logger.log(
            level,
            "job_dead" if job.status == "DEAD" else "job_retry",
            extra={
                "job_id": str(job.id),
                "kind": job.kind,
                "attempt": job.attempts,
                "error": error,
            },
        )
        return False
    queue.succeed(db, job)
    logger.info(
        "job_done",
        extra={
            "job_id": str(job.id),
            "kind": job.kind,
            "ms": round((time.perf_counter() - started) * 1000),
        },
    )
    return True


def run_once(sessions: SessionFactory, worker_id: str, batch: int = 10) -> int:
    """Periodic tasks that are due, then up to `batch` queued jobs. Returns jobs processed."""
    now = utc_now()
    with sessions() as db:
        from app.jobs import schedule  # heavy: load on use, so `check` stays fast

        schedule.run_due(db, now)
        claimed = [job.id for job in queue.claim(db, worker_id, batch)]
    for job_id in claimed:
        with sessions() as db:  # a fresh session per job: one job's failure can't touch another
            process(db, job_id)
    return len(claimed)


def heartbeat(db: Session, worker_id: str, started_at: datetime, jobs_done: int) -> None:
    db.execute(
        insert(WorkerHeartbeat)
        .values(
            worker_id=worker_id, started_at=started_at, last_seen_at=utc_now(), jobs_done=jobs_done
        )
        .on_conflict_do_update(
            index_elements=["worker_id"],
            set_={"last_seen_at": utc_now(), "jobs_done": jobs_done},
        )
    )
    db.commit()


def last_seen(db: Session) -> datetime | None:
    return db.scalar(select(func.max(WorkerHeartbeat.last_seen_at)))


class _Stop:
    requested = False

    def __call__(self, signum: int, frame: FrameType | None) -> None:
        logger.info("worker_stopping", extra={"signal": signum})
        self.requested = True


def main_loop(once: bool = False) -> None:
    settings = get_settings()
    worker_id = queue.worker_name()
    started_at = utc_now()
    stop = _Stop()
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    logger.info("worker_started", extra={"worker_id": worker_id})

    done, last_beat = 0, None
    while not stop.requested:
        try:
            processed = run_once(SessionLocal, worker_id, settings.WORKER_BATCH_SIZE)
            done += processed
            if last_beat is None or utc_now() - last_beat >= HEARTBEAT_EVERY:
                with SessionLocal() as db:
                    heartbeat(db, worker_id, started_at, done)
                last_beat = utc_now()
        except Exception:  # database restarting, network blip…: log, wait, carry on
            logger.exception("worker_loop_error")
            processed = 0
            time.sleep(settings.WORKER_POLL_SECONDS * 5)
        if once:
            break
        if not processed:
            time.sleep(settings.WORKER_POLL_SECONDS)
    logger.info("worker_stopped", extra={"worker_id": worker_id, "jobs_done": done})


def print_status() -> None:
    with SessionLocal() as db:
        s = queue.stats(db)
        print(f"Queue: {s.due} due now, {s.queued} queued, {s.running} running, {s.dead} dead")
        if s.oldest_due_seconds is not None:
            print(f"Oldest due job has waited {s.oldest_due_seconds}s")
        for run in db.scalars(select(ScheduledRun).order_by(ScheduledRun.name)):
            when = run.last_run_at.isoformat(timespec="seconds") if run.last_run_at else "never"
            print(f"Periodic {run.name}: last run {when} ({run.last_status or '-'})")
        for beat in db.scalars(
            select(WorkerHeartbeat).order_by(WorkerHeartbeat.last_seen_at.desc())
        ):
            age = int((utc_now() - beat.last_seen_at).total_seconds())
            print(f"Worker {beat.worker_id}: seen {age}s ago, {beat.jobs_done} jobs done")


def check() -> int:
    with SessionLocal() as db:
        seen = last_seen(db)
    alive = seen is not None and utc_now() - seen <= ALIVE_WITHIN
    return 0 if alive else 1


if __name__ == "__main__":
    configure_logging(get_settings().LOG_LEVEL)
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "status":
        print_status()
    elif command == "check":
        sys.exit(check())
    else:
        main_loop(once=command == "--once")
