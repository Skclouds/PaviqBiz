import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models.auth_session import AuthSession


class SessionRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, session_id: uuid.UUID) -> AuthSession | None:
        return self.db.get(AuthSession, session_id)

    def get_by_token_hash(self, token_hash: str) -> AuthSession | None:
        return self.db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash))

    def add(self, session: AuthSession) -> AuthSession:
        self.db.add(session)
        self.db.flush()
        return session

    def revoke(self, session: AuthSession) -> None:
        if session.revoked_at is None:
            session.revoked_at = datetime.now(UTC)
            self.db.flush()

    def revoke_family(self, family_id: uuid.UUID) -> None:
        self.db.execute(
            update(AuthSession)
            .where(AuthSession.family_id == family_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )

    def revoke_all_for_user(
        self, user_id: uuid.UUID, *, keep_family: uuid.UUID | None = None
    ) -> None:
        """Signs the user out everywhere (optionally except the current browser's session)."""
        stmt = update(AuthSession).where(
            AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)
        )
        if keep_family is not None:
            stmt = stmt.where(AuthSession.family_id != keep_family)
        self.db.execute(stmt.values(revoked_at=datetime.now(UTC)))

    def clear_organization_for_user(
        self, *, user_id: uuid.UUID, organization_id: uuid.UUID
    ) -> None:
        """Called when a user is removed from an organization."""
        self.db.execute(
            update(AuthSession)
            .where(
                AuthSession.user_id == user_id,
                AuthSession.organization_id == organization_id,
                AuthSession.revoked_at.is_(None),
            )
            .values(organization_id=None)
        )
