"""Housekeeping that keeps tables from growing forever. Safe to run any time, any number of times.

    python -m app.maintenance.cleanup   # by hand; the worker also runs it daily at 03:00 IST

Activity logs are deliberately kept: they are the business's audit trail.
"""

import logging
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import delete, func, or_, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.logging import configure_logging
from app.models.account_token import AccountToken
from app.models.auth_session import AuthSession
from app.models.base import utc_now
from app.models.data_import import ImportBatch, ImportStatus
from app.models.email_message import EmailMessage
from app.models.job import Job, JobStatus, WorkerHeartbeat
from app.models.notification import Notification

logger = logging.getLogger("app.maintenance")

# Refresh tokens are useless once expired; keep a grace period for support questions.
SESSION_GRACE = timedelta(days=30)
# Read notifications older than this are noise.
READ_NOTIFICATION_RETENTION = timedelta(days=180)
# Emailed links (used, revoked or expired) and the email delivery log.
ACCOUNT_TOKEN_GRACE = timedelta(days=30)
EMAIL_LOG_RETENTION = timedelta(days=180)
# Finished background jobs (dead ones are kept longer: someone may need to look at them).
SUCCEEDED_JOB_RETENTION = timedelta(days=7)
DEAD_JOB_RETENTION = timedelta(days=90)
# Heartbeats of workers that stopped (old containers).
HEARTBEAT_RETENTION = timedelta(days=7)
# Spreadsheet imports: unconfirmed previews expire after an hour (kept a day), and the copied
# rows of finished imports are cleared after a week. The summary stays as import history.
IMPORT_PREVIEW_RETENTION = timedelta(days=1)
IMPORT_ROWS_RETENTION = timedelta(days=7)


@dataclass(frozen=True)
class CleanupResult:
    sessions: int
    notifications: int
    account_tokens: int = 0
    email_messages: int = 0
    jobs: int = 0
    import_previews: int = 0


def run_cleanup(db: Session) -> CleanupResult:
    now = utc_now()
    # Only expired rows: a revoked-but-unexpired row is still needed to detect token reuse.
    sessions = db.scalars(
        delete(AuthSession)
        .where(AuthSession.expires_at < now - SESSION_GRACE)
        .returning(AuthSession.id)
    ).all()
    notifications = db.scalars(
        delete(Notification)
        .where(
            Notification.read_at.is_not(None),
            Notification.created_at < now - READ_NOTIFICATION_RETENTION,
        )
        .returning(Notification.id)
    ).all()
    stale = now - ACCOUNT_TOKEN_GRACE
    account_tokens = db.scalars(
        delete(AccountToken)
        .where(
            or_(
                AccountToken.used_at < stale,
                AccountToken.revoked_at < stale,
                AccountToken.expires_at < stale,
            )
        )
        .returning(AccountToken.id)
    ).all()
    email_messages = db.scalars(
        delete(EmailMessage)
        .where(EmailMessage.created_at < now - EMAIL_LOG_RETENTION)
        .returning(EmailMessage.id)
    ).all()
    jobs = db.scalars(
        delete(Job)
        .where(
            or_(
                (Job.status == JobStatus.SUCCEEDED)
                & (Job.finished_at < now - SUCCEEDED_JOB_RETENTION),
                (Job.status == JobStatus.DEAD) & (Job.finished_at < now - DEAD_JOB_RETENTION),
            )
        )
        .returning(Job.id)
    ).all()
    import_previews = db.scalars(
        delete(ImportBatch)
        .where(
            ImportBatch.status == ImportStatus.PREVIEWED,
            ImportBatch.created_at < now - IMPORT_PREVIEW_RETENTION,
        )
        .returning(ImportBatch.id)
    ).all()
    db.execute(
        update(ImportBatch)
        .where(
            ImportBatch.status == ImportStatus.COMMITTED,
            ImportBatch.committed_at < now - IMPORT_ROWS_RETENTION,
            func.jsonb_array_length(ImportBatch.rows) > 0,
        )
        .values(rows=[])
    )
    db.execute(
        delete(WorkerHeartbeat).where(WorkerHeartbeat.last_seen_at < now - HEARTBEAT_RETENTION)
    )
    db.commit()
    return CleanupResult(
        sessions=len(sessions),
        notifications=len(notifications),
        account_tokens=len(account_tokens),
        email_messages=len(email_messages),
        jobs=len(jobs),
        import_previews=len(import_previews),
    )


def main() -> None:
    configure_logging(get_settings().LOG_LEVEL)
    with SessionLocal() as db:
        result = run_cleanup(db)
    logger.info(
        "cleanup_done",
        extra={
            "sessions_deleted": result.sessions,
            "notifications_deleted": result.notifications,
            "account_tokens_deleted": result.account_tokens,
            "email_messages_deleted": result.email_messages,
            "jobs_deleted": result.jobs,
            "import_previews_deleted": result.import_previews,
        },
    )


if __name__ == "__main__":
    main()
