import uuid
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.maintenance.cleanup import run_cleanup
from app.models.auth_session import AuthSession
from app.models.base import utc_now
from app.models.notification import Notification, NotificationKind
from tests.helpers import me, owner_with_business


def test_cleanup_prunes_only_stale_rows(client: TestClient, db_session: Session) -> None:
    owner_with_business(client, "owner@example.com")
    profile = me(client)
    user_id = uuid.UUID(profile["user"]["id"])
    org_id = uuid.UUID(profile["organization"]["id"])
    now = utc_now()

    def session_row(expires_in: timedelta, revoked: bool = False) -> AuthSession:
        row = AuthSession(
            user_id=user_id,
            family_id=uuid.uuid4(),
            token_hash=uuid.uuid4().hex + uuid.uuid4().hex,
            expires_at=now + expires_in,
            revoked_at=now if revoked else None,
        )
        db_session.add(row)
        return row

    long_expired = session_row(-timedelta(days=45))
    recently_expired = session_row(-timedelta(days=2))
    revoked_but_live = session_row(timedelta(days=3), revoked=True)  # needed for reuse detection

    def note(age: timedelta, read: bool) -> Notification:
        row = Notification(
            organization_id=org_id,
            user_id=user_id,
            kind=NotificationKind.TASK_ASSIGNED,
            title="Hello",
            read_at=now if read else None,
            created_at=now - age,
        )
        db_session.add(row)
        return row

    old_read = note(timedelta(days=200), read=True)
    old_unread = note(timedelta(days=200), read=False)
    new_read = note(timedelta(days=5), read=True)
    db_session.flush()

    result = run_cleanup(db_session)
    assert (result.sessions, result.notifications) == (1, 1)

    session_ids = set(db_session.scalars(select(AuthSession.id)))
    assert long_expired.id not in session_ids
    assert {recently_expired.id, revoked_but_live.id} <= session_ids
    note_ids = set(db_session.scalars(select(Notification.id)))
    assert old_read.id not in note_ids
    assert {old_unread.id, new_read.id} <= note_ids
    # The signed-in session is untouched, so the app keeps working.
    assert client.get("/api/v1/auth/me").status_code == 200
