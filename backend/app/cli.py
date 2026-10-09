"""Operator commands, run on the server (or in the backend container):

    python -m app.cli platform-admin grant someone@paviqlabs.com --role ADMIN
    python -m app.cli platform-admin revoke someone@paviqlabs.com
    python -m app.cli platform-admin list

Platform admin access (Phase 19) can only be granted here, never through the API or web app, so
a compromised business account can't promote itself. The person must already have a PaviqBiz
account with a confirmed email. Every change is written to the platform audit log.
"""

import argparse
import sys
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.platform import PlatformRole
from app.models.platform import PlatformAdmin, PlatformAuditLog
from app.repositories.user_repository import UserRepository


def grant(db: Session, email: str, role: PlatformRole) -> str:
    user = UserRepository(db).get_by_email(email.strip().lower())
    if user is None:
        raise SystemExit(f"No PaviqBiz account uses {email}. Sign up first, then run this again.")
    if not user.email_verified:
        raise SystemExit(f"{email} hasn't confirmed their email address yet.")
    admin = db.scalar(select(PlatformAdmin).where(PlatformAdmin.user_id == user.id))
    if admin is None:
        db.add(PlatformAdmin(user_id=user.id, role=role))
    else:
        admin.role = role
    db.add(
        PlatformAuditLog(
            admin_user_id=None,
            action="platform_admin.granted",
            details={"user_id": str(user.id), "role": role.value, "via": "cli"},
        )
    )
    db.commit()
    return f"{email} is now a platform {role.value}. They can open /admin (after signing in)."


def revoke(db: Session, email: str) -> str:
    user = UserRepository(db).get_by_email(email.strip().lower())
    admin = (
        db.scalar(select(PlatformAdmin).where(PlatformAdmin.user_id == user.id)) if user else None
    )
    if user is None or admin is None:
        raise SystemExit(f"{email} isn't a platform admin.")
    db.delete(admin)
    db.add(
        PlatformAuditLog(
            admin_user_id=None,
            action="platform_admin.revoked",
            details={"user_id": str(user.id), "via": "cli"},
        )
    )
    db.commit()
    return f"{email} no longer has platform access (from their next request)."


def list_admins(db: Session) -> str:
    rows = db.scalars(select(PlatformAdmin).order_by(PlatformAdmin.created_at))
    lines = [f"{a.user.email}\t{a.role.value}\tsince {a.created_at:%Y-%m-%d}" for a in rows]
    return "\n".join(lines) or "No platform admins yet."


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    groups = parser.add_subparsers(dest="group", required=True)
    admins = groups.add_parser("platform-admin", help="PaviqLabs staff access to the admin console")
    actions = admins.add_subparsers(dest="action", required=True)
    grant_cmd = actions.add_parser("grant")
    grant_cmd.add_argument("email")
    grant_cmd.add_argument("--role", choices=[r.value for r in PlatformRole], default="SUPPORT")
    revoke_cmd = actions.add_parser("revoke")
    revoke_cmd.add_argument("email")
    actions.add_parser("list")
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        if args.action == "grant":
            print(grant(db, args.email, PlatformRole(args.role)))
        elif args.action == "revoke":
            print(revoke(db, args.email))
        else:
            print(list_admins(db))
    return 0


if __name__ == "__main__":
    sys.exit(main())
