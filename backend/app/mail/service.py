"""Sending an email and recording what happened.

Call `deliver` after the business change it's about has been committed: an email failure must
never undo (or half-undo) the account change itself, and the person sees an honest result
("sent" / "couldn't send — try again").
"""

import logging
import uuid

from sqlalchemy.orm import Session

from app.mail.backends import EmailDeliveryError, OutgoingEmail, get_backend
from app.mail.templates import RenderedEmail
from app.models.email_message import EmailMessage, EmailStatus

logger = logging.getLogger("app.mail")


def deliver(
    db: Session,
    rendered: RenderedEmail,
    *,
    to: str,
    user_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
) -> EmailStatus:
    email = OutgoingEmail(
        to=to,
        subject=rendered.subject,
        text=rendered.text,
        html=rendered.html,
        template=rendered.template,
    )
    log = EmailMessage(
        to_email=to,
        template=rendered.template,
        subject=rendered.subject[:200],
        user_id=user_id,
        organization_id=organization_id,
    )
    try:
        log.provider_message_id = get_backend().send(email)[:200]
        log.status = EmailStatus.SENT
    except EmailDeliveryError as exc:
        log.status = EmailStatus.FAILED
        log.error = str(exc)[:300]
    except Exception:  # a bug or misconfiguration must not turn into a failed signup/invite
        logger.exception("email_backend_error", extra={"template": rendered.template})
        log.status = EmailStatus.FAILED
        log.error = "Unexpected error while sending"
    db.add(log)
    db.commit()
    # Ids only in the application log: no addresses, subjects or links.
    logger.log(
        logging.INFO if log.status is EmailStatus.SENT else logging.WARNING,
        "email_" + log.status.lower(),
        extra={"email_id": str(log.id), "template": rendered.template, "error": log.error},
    )
    return log.status
