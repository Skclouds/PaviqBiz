"""Request-scoped identity objects passed from API dependencies into services."""

from dataclasses import dataclass

from app.core.permissions import Permission, Role, has_permission
from app.core.platform import PLATFORM_ROLE_PERMISSIONS, PlatformPermission, PlatformRole
from app.models.auth_session import AuthSession
from app.models.organization import Organization
from app.models.user import User


@dataclass(frozen=True)
class ClientInfo:
    ip_address: str | None
    user_agent: str | None


@dataclass(frozen=True)
class AuthContext:
    """An authenticated user and their current session (organization not yet required)."""

    user: User
    session: AuthSession
    client: ClientInfo


@dataclass(frozen=True)
class TenantContext:
    """An authenticated user acting inside one organization they are verified to belong to.

    Services that touch business data take this, and scope every query by `organization.id`.
    """

    user: User
    session: AuthSession
    organization: Organization
    role: Role
    client: ClientInfo

    def can(self, permission: Permission) -> bool:
        return has_permission(self.role, permission)


@dataclass(frozen=True)
class PlatformContext:
    """A PaviqLabs staff member in the admin console (Phase 19). Carries no business: platform
    services never read a business's customers, sales or money through this."""

    user: User
    session: AuthSession
    role: PlatformRole
    client: ClientInfo

    def can(self, permission: PlatformPermission) -> bool:
        return permission in PLATFORM_ROLE_PERMISSIONS.get(self.role, frozenset())
