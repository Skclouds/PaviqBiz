"""Email content. Every email has a plain-text and an HTML version with the same words.

Copy rules: plain, friendly English; say what happened, what to do, and how long the link
works; tell people what to do if they didn't ask for it. No tracking pixels, no external images.
"""

from dataclasses import dataclass
from html import escape

BRAND_NAVY = "#0d1f4f"
BRAND_BLUE = "#2563eb"


@dataclass(frozen=True)
class RenderedEmail:
    template: str
    subject: str
    text: str
    html: str


def _layout(
    *, heading: str, paragraphs: list[str], button: tuple[str, str] | None, footer: str
) -> str:
    """`paragraphs` and `footer` are already-escaped HTML fragments."""
    body = "".join(
        f'<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#1f2937">{p}</p>'
        for p in paragraphs
    )
    if button:
        label, url = button
        body += (
            '<p style="margin:24px 0">'
            f'<a href="{escape(url)}" style="background:{BRAND_BLUE};color:#ffffff;'
            "text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;"
            f'font-size:15px;display:inline-block">{escape(label)}</a></p>'
            '<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#6b7280">'
            "If the button doesn't work, copy this link into your browser:<br>"
            f'<a href="{escape(url)}" style="color:{BRAND_BLUE};word-break:break-all">'
            f"{escape(url)}</a></p>"
        )
    return (
        '<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:'
        '-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="background:#f3f4f6;padding:24px 12px"><tr><td align="center">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="max-width:520px;background:#ffffff;border-radius:12px;padding:28px">'
        f'<tr><td><p style="margin:0 0 20px;font-size:18px;font-weight:700;color:{BRAND_NAVY}">'
        f'Paviq<span style="color:{BRAND_BLUE}">Biz</span></p>'
        f'<h1 style="margin:0 0 16px;font-size:20px;color:{BRAND_NAVY}">{escape(heading)}</h1>'
        f"{body}"
        f'<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#9ca3af">{footer}</p>'
        "</td></tr></table></td></tr></table></body></html>"
    )


def _text(*lines: str) -> str:
    return "\n\n".join(lines) + "\n\n— PaviqBiz\n"


def _first_name(full_name: str) -> str:
    return full_name.split()[0] if full_name.strip() else "there"


def verify_email(*, full_name: str, link: str, hours: int) -> RenderedEmail:
    name = _first_name(full_name)
    subject = "Confirm your email for PaviqBiz"
    return RenderedEmail(
        "verify_email",
        subject,
        _text(
            f"Hi {name},",
            "Please confirm this is your email address, so you can invite your team and get "
            "important account messages:",
            link,
            f"The link works for {hours} hours. If you didn't create a PaviqBiz account, you can "
            "ignore this email.",
        ),
        _layout(
            heading="Confirm your email",
            paragraphs=[
                f"Hi {escape(name)},",
                "Please confirm this is your email address, so you can invite your team and get "
                "important account messages.",
            ],
            button=("Confirm email", link),
            footer=f"The link works for {hours} hours. If you didn't create a PaviqBiz account, "
            "you can ignore this email.",
        ),
    )


def reset_password(*, full_name: str, link: str, minutes: int) -> RenderedEmail:
    name = _first_name(full_name)
    subject = "Reset your PaviqBiz password"
    return RenderedEmail(
        "reset_password",
        subject,
        _text(
            f"Hi {name},",
            "We received a request to reset your PaviqBiz password. Choose a new one here:",
            link,
            f"The link works for {minutes} minutes and can be used once. If you didn't ask for "
            "this, ignore this email: your password stays the same.",
        ),
        _layout(
            heading="Reset your password",
            paragraphs=[
                f"Hi {escape(name)},",
                "We received a request to reset your PaviqBiz password. Choose a new one with "
                "the button below.",
            ],
            button=("Choose a new password", link),
            footer=f"The link works for {minutes} minutes and can be used once. If you didn't "
            "ask for this, ignore this email: your password stays the same.",
        ),
    )


def password_changed(*, full_name: str, login_link: str, reset_link: str) -> RenderedEmail:
    name = _first_name(full_name)
    subject = "Your PaviqBiz password was changed"
    return RenderedEmail(
        "password_changed",
        subject,
        _text(
            f"Hi {name},",
            "The password for your PaviqBiz account was just changed, and you were signed out "
            "on your other devices.",
            f"If this was you, there's nothing else to do. Log in: {login_link}",
            f"If it wasn't you, reset your password now: {reset_link} and tell your business "
            "owner.",
        ),
        _layout(
            heading="Your password was changed",
            paragraphs=[
                f"Hi {escape(name)},",
                "The password for your PaviqBiz account was just changed, and you were signed "
                "out on your other devices.",
                "If this was you, there's nothing else to do.",
                f'If it wasn\'t you, <a href="{escape(reset_link)}" style="color:{BRAND_BLUE}">'
                "reset your password now</a> and tell your business owner.",
            ],
            button=("Log in", login_link),
            footer="You're receiving this because it's about the security of your account.",
        ),
    )


def invitation(
    *, inviter: str, business: str, role: str, link: str, days: int, email: str
) -> RenderedEmail:
    role_text = "an owner" if role == "OWNER" else "a team member"
    subject = f"{inviter} invited you to {business} on PaviqBiz"
    return RenderedEmail(
        "invitation",
        subject,
        _text(
            "Hi,",
            f"{inviter} has invited you to join {business} on PaviqBiz as {role_text}. PaviqBiz "
            "is where the business keeps its sales, payments, stock and tasks.",
            f"Accept the invitation: {link}",
            f"The invitation is for {email} and works for {days} days. If you weren't expecting "
            "it, you can ignore this email.",
        ),
        _layout(
            heading=f"Join {business} on PaviqBiz",
            paragraphs=[
                "Hi,",
                f"<b>{escape(inviter)}</b> has invited you to join <b>{escape(business)}</b> on "
                f"PaviqBiz as {role_text}. PaviqBiz is where the business keeps its sales, "
                "payments, stock and tasks.",
            ],
            button=("Accept invitation", link),
            footer=f"This invitation is for {escape(email)} and works for {days} days. If you "
            "weren't expecting it, you can ignore this email.",
        ),
    )


def task_reminder(
    *, full_name: str, title: str, business: str, due: str | None, link: str
) -> RenderedEmail:
    name = _first_name(full_name)
    when = f" It's due {due}." if due else ""
    subject = f"Reminder: {title}"
    return RenderedEmail(
        "task_reminder",
        subject,
        _text(
            f"Hi {name},",
            f"This is the reminder you asked for in {business}: {title}.{when}",
            f"Open the task: {link}",
            "You're receiving this because a reminder was set on a task assigned to you.",
        ),
        _layout(
            heading="Task reminder",
            paragraphs=[
                f"Hi {escape(name)},",
                f"This is the reminder you asked for in <b>{escape(business)}</b>: "
                f"<b>{escape(title)}</b>.{escape(when)}",
            ],
            button=("Open the task", link),
            footer="You're receiving this because a reminder was set on a task assigned to you.",
        ),
    )


def billing_notice(
    *, full_name: str, business: str, kind: str, facts: dict[str, str], link: str
) -> RenderedEmail:
    """Plan and billing emails to a business's owners (Phase 19). `facts` holds already-
    formatted values: plan, date, amount, invoice."""
    name = _first_name(full_name)
    plan, date = facts.get("plan", ""), facts.get("date", "")
    copy: dict[str, tuple[str, str, list[str], str]] = {
        "paid": (
            f"Payment received: {plan} plan for {business}",
            "Thank you, payment received",
            [
                f"We've received {facts.get('amount', '')} for the {plan} plan "
                f"({facts.get('cycle', '')}) for {business}.",
                f"Your plan runs until {date}." if date else "",
                f"Invoice {facts['invoice']} is in Settings → Plan & billing."
                if facts.get("invoice")
                else "",
            ],
            "Open Plan & billing",
        ),
        "trial_ending": (
            f"Your PaviqBiz trial ends on {date}",
            "Your free trial ends soon",
            [
                f"The free trial of the {plan} plan for {business} ends on {date}.",
                "To keep its features, choose a plan before then. If you don't, the business "
                "moves to the free Starter plan. Nothing is deleted.",
            ],
            "Choose a plan",
        ),
        "renew_7d": (
            f"Your {plan} plan ends on {date}",
            "Time to renew",
            [
                f"The {plan} plan for {business} is paid until {date}.",
                "Renew now and the new period starts when this one ends. Nothing is charged "
                "automatically.",
            ],
            "Renew plan",
        ),
        "renew_1d": (
            f"Reminder: your {plan} plan ends tomorrow",
            "Your plan ends tomorrow",
            [
                f"The {plan} plan for {business} is paid until {date}.",
                "Renew today to keep using its features without a break.",
            ],
            "Renew plan",
        ),
        "past_due": (
            f"Your {plan} plan has ended: renew by {date}",
            "Your plan has ended",
            [
                f"The paid period of the {plan} plan for {business} has ended.",
                f"You can keep using its features until {date}. After that the business moves "
                "to the free Starter plan. Your data stays safe either way.",
            ],
            "Renew plan",
        ),
        "starter_trial_ended": (
            f"{business} is now on the Starter plan",
            "Your trial has ended",
            [
                f"The free trial for {business} has ended, so it's now on the free Starter plan.",
                "All your data is still there. Upgrade any time to get the paid features back.",
            ],
            "See plans",
        ),
        "starter_period_ended": (
            f"{business} is now on the Starter plan",
            "You're now on Starter",
            [
                f"The {facts.get('previous', 'paid')} plan for {business} wasn't renewed, so the "
                "business is now on the free Starter plan.",
                "All your data is still there. Upgrade any time to get the paid features back.",
            ],
            "See plans",
        ),
    }
    subject, heading, lines, button = copy[kind]
    lines = [line for line in lines if line]
    footer = "You're receiving this because you're an owner of this business on PaviqBiz."
    return RenderedEmail(
        f"billing_{kind}",
        subject,
        _text(f"Hi {name},", *lines, f"{button}: {link}", footer),
        _layout(
            heading=heading,
            paragraphs=[f"Hi {escape(name)},", *(escape(line) for line in lines)],
            button=(button, link),
            footer=footer,
        ),
    )
