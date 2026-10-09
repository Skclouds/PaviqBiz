import smtplib
from datetime import timedelta
from email.message import EmailMessage as MimeMessage
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.mail import templates
from app.mail.backends import EmailDeliveryError, OutgoingEmail, SmtpBackend, get_backend
from app.maintenance.cleanup import run_cleanup
from app.models.account_token import AccountToken
from app.models.base import utc_now
from app.models.email_message import EmailMessage
from tests.helpers import signup

EMAIL = OutgoingEmail(
    to="anil@example.com",
    subject="Hello",
    text="Plain body",
    html="<p>HTML body</p>",
    template="verify_email",
)


class FakeSMTP:
    """Records what the SMTP backend does; `errors` are raised by send_message in order."""

    instances: list["FakeSMTP"] = []
    errors: list[Exception] = []

    def __init__(self, host: str, port: int, timeout: int, **kwargs: Any) -> None:
        self.host, self.port, self.timeout = host, port, timeout
        self.local_hostname = kwargs.get("local_hostname")
        self.calls: list[str] = []
        self.sent: list[MimeMessage] = []
        FakeSMTP.instances.append(self)

    def __enter__(self) -> "FakeSMTP":
        return self

    def __exit__(self, *_: object) -> None:
        self.calls.append("quit")

    def starttls(self, context: object) -> None:
        self.calls.append("starttls")

    def login(self, user: str, password: str) -> None:
        self.calls.append(f"login:{user}")

    def send_message(self, message: MimeMessage) -> None:
        if FakeSMTP.errors:
            raise FakeSMTP.errors.pop(0)
        self.sent.append(message)


@pytest.fixture
def fake_smtp(monkeypatch: pytest.MonkeyPatch) -> type[FakeSMTP]:
    FakeSMTP.instances, FakeSMTP.errors = [], []
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    return FakeSMTP


def smtp_settings(**overrides: Any) -> Settings:
    return Settings(
        EMAIL_BACKEND="smtp",
        SMTP_HOST="smtp.example.com",
        SMTP_USERNAME="apikey",
        SMTP_PASSWORD="secret-value",
        EMAIL_FROM="PaviqBiz <no-reply@paviqbiz.com>",
        EMAIL_REPLY_TO="support@paviqbiz.com",
        **overrides,
    )


def test_smtp_sends_a_two_part_message(fake_smtp: type[FakeSMTP]) -> None:
    message_id = SmtpBackend(smtp_settings()).send(EMAIL)
    [server] = fake_smtp.instances
    assert (server.host, server.port, server.timeout) == ("smtp.example.com", 587, 10)
    assert server.local_hostname == "paviqbiz.com"  # no slow reverse-DNS lookup for EHLO
    assert server.calls == ["starttls", "login:apikey", "quit"]
    [sent] = server.sent
    assert (sent["From"], sent["To"], sent["Reply-To"]) == (
        "PaviqBiz <no-reply@paviqbiz.com>",
        "anil@example.com",
        "support@paviqbiz.com",
    )
    assert message_id == sent["Message-ID"] and message_id.endswith("@paviqbiz.com>")
    parts = [p.get_content_type() for p in sent.iter_parts()]
    assert parts == ["text/plain", "text/html"]


def test_smtp_retries_a_dropped_connection_once(fake_smtp: type[FakeSMTP]) -> None:
    fake_smtp.errors = [smtplib.SMTPServerDisconnected("bye")]
    SmtpBackend(smtp_settings()).send(EMAIL)
    assert len(fake_smtp.instances) == 2


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (smtplib.SMTPAuthenticationError(535, b"bad creds"), "rejected the login"),
        (smtplib.SMTPRecipientsRefused({"anil@example.com": (550, b"no")}), "address was refused"),
        (smtplib.SMTPDataError(554, b"spam"), "could not be sent"),
    ],
)
def test_smtp_errors_become_short_safe_reasons(
    fake_smtp: type[FakeSMTP], error: Exception, reason: str
) -> None:
    fake_smtp.errors = [error, error]
    with pytest.raises(EmailDeliveryError, match=reason) as exc:
        SmtpBackend(smtp_settings()).send(EMAIL)
    assert "secret-value" not in str(exc.value)


def test_console_backend_is_refused_outside_development() -> None:
    staging = Settings(ENVIRONMENT="development", EMAIL_BACKEND="console")
    assert type(get_backend(staging)).__name__ == "ConsoleBackend"
    staging.ENVIRONMENT = "staging"  # (bypassing config validation, as a misconfiguration would)
    with pytest.raises(RuntimeError, match="development only"):
        get_backend(staging)


def test_templates_escape_what_people_typed() -> None:
    email = templates.invitation(
        inviter='<script>alert("x")</script>',
        business="Sharma & Sons",
        role="STAFF",
        link="https://app.paviqbiz.com/invite#token=abc",
        days=7,
        email="anil@example.com",
    )
    assert "<script>" not in email.html and "&lt;script&gt;" in email.html
    assert "Sharma &amp; Sons" in email.html
    assert "Sharma & Sons" in email.text  # plain text stays readable
    assert email.subject == '<script>alert("x")</script> invited you to Sharma & Sons on PaviqBiz'


def test_cleanup_prunes_old_links_and_email_logs(client: TestClient, db_session: Session) -> None:
    signup(client, "priya@example.com")
    old = utc_now() - timedelta(days=200)
    token = db_session.scalars(select(AccountToken)).one()
    log = db_session.scalars(select(EmailMessage)).one()
    token.expires_at, log.created_at = old, old
    db_session.flush()
    result = run_cleanup(db_session)
    assert (result.account_tokens, result.email_messages) == (1, 1)
