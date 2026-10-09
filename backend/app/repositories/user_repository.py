import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.user import User


class UserRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, user_id: uuid.UUID) -> User | None:
        return self.db.get(User, user_id)

    def get_by_email(self, email: str) -> User | None:
        return self.db.scalar(select(User).where(User.email == email.strip().lower()))

    def add(self, *, email: str, full_name: str, password_hash: str, locale: str = "en") -> User:
        user = User(
            email=email.strip().lower(),
            full_name=full_name,
            password_hash=password_hash,
            locale=locale,
        )
        self.db.add(user)
        self.db.flush()
        return user
