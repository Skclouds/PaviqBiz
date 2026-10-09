"""Platform (PaviqLabs staff) roles and permissions (Phase 19).

Deliberately separate from `app.core.permissions`: being a business OWNER never gives platform
access, and being a platform admin never gives access to a business's customers, sales or money.
Platform roles are granted only from the command line (`python -m app.cli platform-admin ...`).
"""

from enum import StrEnum


class PlatformRole(StrEnum):
    ADMIN = "ADMIN"  # manages plans, subscriptions and suspensions
    SUPPORT = "SUPPORT"  # read-only: helps customers with billing questions


class PlatformPermission(StrEnum):
    BUSINESSES_VIEW = "platform:businesses:view"  # list businesses, subscription, usage counts
    BILLING_VIEW = "platform:billing:view"  # billing records of any business
    SUBSCRIPTIONS_MANAGE = "platform:subscriptions:manage"  # extend trials, record payments
    BUSINESSES_SUSPEND = "platform:businesses:suspend"
    PLANS_MANAGE = "platform:plans:manage"
    AUDIT_VIEW = "platform:audit:view"


PLATFORM_ROLE_PERMISSIONS: dict[PlatformRole, frozenset[PlatformPermission]] = {
    PlatformRole.ADMIN: frozenset(PlatformPermission),
    PlatformRole.SUPPORT: frozenset(
        {
            PlatformPermission.BUSINESSES_VIEW,
            PlatformPermission.BILLING_VIEW,
            PlatformPermission.AUDIT_VIEW,
        }
    ),
}


def platform_permissions_for(role: PlatformRole | None) -> list[str]:
    if role is None:
        return []
    return sorted(PLATFORM_ROLE_PERMISSIONS.get(role, frozenset()))
