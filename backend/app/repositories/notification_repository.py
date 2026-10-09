import uuid
from datetime import UTC, datetime

from sqlalchemy import Select, func, select, update

from app.models.notification import Notification
from app.repositories.base import TenantRepository


class NotificationRepository(TenantRepository[Notification]):
    """Notifications are per user AND per organization: a person in two businesses only sees
    the current business's notifications."""

    model = Notification

    def for_user(self, user_id: uuid.UUID) -> Select[Notification]:
        return self.scoped().where(Notification.user_id == user_id)

    def list_for_user(
        self, user_id: uuid.UUID, *, unread_only: bool, page: int, page_size: int
    ) -> tuple[list[Notification], int]:
        stmt = self.for_user(user_id)
        if unread_only:
            stmt = stmt.where(Notification.read_at.is_(None))
        stmt = stmt.order_by(Notification.created_at.desc(), Notification.id)
        return self.paginate(stmt, page=page, page_size=page_size)

    def unread_count(self, user_id: uuid.UUID) -> int:
        return (
            self.db.scalar(
                select(func.count()).select_from(
                    self.for_user(user_id).where(Notification.read_at.is_(None)).subquery()
                )
            )
            or 0
        )

    def get_for_user(self, user_id: uuid.UUID, notification_id: uuid.UUID) -> Notification | None:
        return self.db.scalar(self.for_user(user_id).where(Notification.id == notification_id))

    def mark_all_read(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            update(Notification)
            .where(
                Notification.organization_id == self.organization_id,
                Notification.user_id == user_id,
                Notification.read_at.is_(None),
            )
            .values(read_at=datetime.now(UTC))
        )
