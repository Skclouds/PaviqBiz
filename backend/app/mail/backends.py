"""Ways to hand an email to the outside world. Each returns a provider message id or raises
EmailDeliveryError with a short, secret-free reason."""

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage as MimeMessage
from email.utils import formataddr, make_msgid, parseaddr
from typing import Protocol

from app.core.config import Settings, get_settings

logger = logging.getLogger("app.mail")


@dataclass(frozen=True)
class Attachment:
    filename: str
    content: bytes
    mime_type: str = "application/pdf"


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    text: str
    html: str
    template: str
    reply_to: str | None = None
    # Shown as the sender's name (the address stays EMAIL_FROM's), e.g. a business's name.
    from_name: str | None = None
    attachments: tuple[Attachment, ...] = ()


class EmailDeliveryError(Exception):
    """The provider refused the message or couldn't be reached (message is safe to store).
    `permanent` = retrying won't help (e.g. the address was refused)."""

    def __init__(self, message: str, *, permanent: bool = False) -> None:
        super().__init__(message)
        self.permanent = permanent


class EmailBackend(Protocol):
    def send(self, email: OutgoingEmail) -> str: ...


def _mime(email: OutgoingEmail, settings: Settings) -> MimeMessage:
    name, address = parseaddr(settings.EMAIL_FROM)
    message = MimeMessage()
    message["From"] = formataddr(
        (f"{email.from_name} via PaviqBiz" if email.from_name else name, address)
    )
    message["To"] = email.to
    message["Subject"] = email.subject
    message["Message-ID"] = make_msgid(domain=address.rpartition("@")[2] or None)
    reply_to = email.reply_to or settings.EMAIL_REPLY_TO
    if reply_to:
        message["Reply-To"] = reply_to
    message.set_content(email.text)
    message.add_alternative(email.html, subtype="html")
    for attachment in email.attachments:
        maintype, _, subtype = attachment.mime_type.partition("/")
        message.add_attachment(
            attachment.content, maintype=maintype, subtype=subtype, filename=attachment.filename
        )
    return message


class SmtpBackend:
    """Any SMTP provider (Amazon SES, Brevo, Zoho, Google Workspace…), or Mailpit locally."""

    # Errors worth one immediate retry (connection dropped, server busy).
    _TRANSIENT = (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError, TimeoutError)

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send(self, email: OutgoingEmail) -> str:
        message = _mime(email, self.settings)
        for attempt in (1, 2):
            try:
                self._deliver(message)
                return str(message["Message-ID"])
            except self._TRANSIENT as exc:
                if attempt == 2:
                    raise EmailDeliveryError(
                        f"Email server unavailable ({type(exc).__name__})"
                    ) from exc
            except smtplib.SMTPAuthenticationError as exc:
                raise EmailDeliveryError(
                    "Email server rejected the login (check SMTP settings)"
                ) from exc
            except smtplib.SMTPRecipientsRefused as exc:
                raise EmailDeliveryError(
                    "The email address was refused by the server", permanent=True
                ) from exc
            except (smtplib.SMTPException, OSError) as exc:
                raise EmailDeliveryError(f"Email could not be sent ({type(exc).__name__})") from exc
        raise EmailDeliveryError("Email could not be sent")  # pragma: no cover (loop returns)

    def _deliver(self, message: MimeMessage) -> None:
        s = self.settings
        host = s.SMTP_HOST or "localhost"
        # The name we greet the server with (EHLO). Without it smtplib calls socket.getfqdn(),
        # a reverse-DNS lookup that can stall for seconds in containers.
        helo = parseaddr(s.EMAIL_FROM)[1].rpartition("@")[2] or "localhost"
        context = ssl.create_default_context()
        smtp: smtplib.SMTP
        if s.SMTP_SECURITY == "ssl":
            smtp = smtplib.SMTP_SSL(
                host,
                s.SMTP_PORT,
                local_hostname=helo,
                timeout=s.SMTP_TIMEOUT_SECONDS,
                context=context,
            )
        else:
            smtp = smtplib.SMTP(
                host, s.SMTP_PORT, local_hostname=helo, timeout=s.SMTP_TIMEOUT_SECONDS
            )
        with smtp:
            if s.SMTP_SECURITY == "starttls":
                smtp.starttls(context=context)
            if s.SMTP_USERNAME and s.SMTP_PASSWORD:
                smtp.login(s.SMTP_USERNAME, s.SMTP_PASSWORD)
            smtp.send_message(message)


class ConsoleBackend:
    """Development only: prints the email (including its link) to the log."""

    def send(self, email: OutgoingEmail) -> str:
        logger.info(
            "email_console",
            extra={"to": email.to, "subject": email.subject, "body": email.text},
        )
        return "console"


@dataclass
class MemoryBackend:
    """Tests: keeps sent emails in a list. Set `fail_next` to simulate a provider failure."""

    outbox: list[OutgoingEmail] = field(default_factory=list)
    fail_next: int = 0

    def send(self, email: OutgoingEmail) -> str:
        if self.fail_next:
            self.fail_next -= 1
            raise EmailDeliveryError("Email server unavailable (simulated)")
        self.outbox.append(email)
        return f"memory-{len(self.outbox)}"


memory_backend = MemoryBackend()


def get_backend(settings: Settings | None = None) -> EmailBackend:
    settings = settings or get_settings()
    backend = settings.email_backend
    if backend == "smtp":
        return SmtpBackend(settings)
    if backend == "memory":
        return memory_backend
    if settings.ENVIRONMENT not in ("development", "test"):
        # Never print single-use links to logs outside development (config also forbids it).
        raise RuntimeError("The console email backend is for development only")
    return ConsoleBackend()
