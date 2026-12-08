"""Test fixtures.

Tests run against a real PostgreSQL database (`<DATABASE_URL db>_test`, or TEST_DATABASE_URL).
It is created if missing and migrated from scratch once per run — which also proves the
migrations work. Each test runs inside a transaction that is rolled back afterwards, so tests
are isolated and leave no data behind.
"""

import os
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.mail.backends import memory_backend
from app.main import create_app
from app.services.account_service import (
    change_password_limiter,
    reset_email_limiter,
    reset_ip_limiter,
    verify_resend_limiter,
)
from app.services.assistant_service import assistant_limiter
from app.services.auth_service import account_limiter, login_limiter, signup_limiter
from app.services.invitation_service import invite_limiter

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _test_database_url() -> str:
    explicit = os.getenv("TEST_DATABASE_URL")
    if explicit:
        return explicit
    url = make_url(get_settings().DATABASE_URL)
    return url.set(database=f"{url.database}_test").render_as_string(hide_password=False)


@pytest.fixture(scope="session")
def db_engine() -> Iterator[Engine]:
    url = make_url(_test_database_url())
    assert url.database and url.database.endswith("_test"), "refusing to run tests on a non-test DB"

    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        exists = conn.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
        )
        if not exists:
            conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    admin.dispose()

    rendered = url.render_as_string(hide_password=False)
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", rendered.replace("%", "%%"))
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "head")

    engine = create_engine(rendered)
    yield engine
    engine.dispose()


@pytest.fixture
def db_session(db_engine: Engine) -> Iterator[Session]:
    connection = db_engine.connect()
    transaction = connection.begin()
    # Service-level commit() only releases a SAVEPOINT; the outer transaction is rolled back.
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        autoflush=False,
        expire_on_commit=False,
    )
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def app(db_session: Session) -> FastAPI:
    for limiter in (
        login_limiter,
        account_limiter,
        signup_limiter,
        reset_ip_limiter,
        reset_email_limiter,
        verify_resend_limiter,
        change_password_limiter,
        invite_limiter,
        assistant_limiter,
    ):
        limiter.clear()
    # Emails go to an in-memory outbox (whatever ENVIRONMENT the local .env says).
    get_settings().EMAIL_BACKEND = "memory"
    memory_backend.outbox.clear()
    memory_backend.fail_next = 0
    application = create_app()

    def override_get_db() -> Iterator[Session]:
        # Same all-or-nothing behaviour as app.core.database.get_db, on the shared test session
        # (rollback here returns to the last SAVEPOINT, undoing only the failed request).
        try:
            yield db_session
        except Exception:
            db_session.rollback()
            raise

    application.dependency_overrides[get_db] = override_get_db
    return application


@pytest.fixture
def make_client(app: FastAPI) -> Iterator[Callable[[], TestClient]]:
    """Each call returns a client with its own cookie jar (i.e. a separate browser)."""
    clients: list[TestClient] = []

    def factory() -> TestClient:
        test_client = TestClient(app, raise_server_exceptions=False)
        test_client.__enter__()
        clients.append(test_client)
        return test_client

    yield factory
    for test_client in clients:
        test_client.__exit__(None, None, None)


@pytest.fixture
def client(make_client: Callable[[], TestClient]) -> TestClient:
    return make_client()
