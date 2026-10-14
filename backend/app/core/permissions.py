"""Roles and permissions.

Routes check *permissions*, never role names, so adding ADMIN / MANAGER / ACCOUNTANT later is a
matter of adding the role and its permission set here.
"""

from enum import StrEnum


class Role(StrEnum):
    OWNER = "OWNER"
    STAFF = "STAFF"


class Permission(StrEnum):
    ORGANIZATION_VIEW = "organization:view"
    ORGANIZATION_UPDATE = "organization:update"
    MEMBERS_VIEW = "members:view"
    MEMBERS_MANAGE = "members:manage"
    ACTIVITY_VIEW = "activity:view"
    CUSTOMERS_VIEW = "customers:view"
    CUSTOMERS_CREATE = "customers:create"
    CUSTOMERS_UPDATE = "customers:update"
    CUSTOMERS_DELETE = "customers:delete"
    PRODUCTS_VIEW = "products:view"
    PRODUCTS_MANAGE = "products:manage"
    SALES_VIEW = "sales:view"
    SALES_CREATE = "sales:create"
    SALES_UPDATE = "sales:update"
    SALES_CANCEL = "sales:cancel"
    PAYMENTS_VIEW = "payments:view"
    PAYMENTS_CREATE = "payments:create"
    PAYMENTS_VOID = "payments:void"
    # Expenses can include salaries: staff record expenses and see only their own.
    EXPENSES_CREATE = "expenses:create"
    EXPENSES_VIEW_ALL = "expenses:view_all"
    EXPENSES_MANAGE = "expenses:manage"  # edit/delete any expense, manage categories
    TASKS_USE = "tasks:use"  # see all tasks; create; edit own/assigned; delete own
    TASKS_MANAGE = "tasks:manage"  # edit/delete any task
    INVENTORY_VIEW = "inventory:view"
    INVENTORY_RECEIVE = "inventory:receive"  # record stock received
    INVENTORY_ADJUST = "inventory:adjust"  # remove stock, set physical counts
    # Reports show business-wide money (including expenses/salaries): owners only for now.
    REPORTS_VIEW = "reports:view"
    # Suppliers, purchase bills and cost prices are commercially sensitive: owners only for now.
    SUPPLIERS_VIEW = "suppliers:view"
    SUPPLIERS_MANAGE = "suppliers:manage"
    PURCHASES_VIEW = "purchases:view"  # purchase bills, supplier payments, cost prices
    PURCHASES_MANAGE = "purchases:manage"  # record/edit/cancel bills, pay suppliers, set costs
    # Collections (Phase 15): statements, promises to pay, reminders, follow-up log.
    COLLECTIONS_VIEW = "collections:view"
    COLLECTIONS_MANAGE = "collections:manage"
    # Customer messaging (Phase 17). Connecting WhatsApp and setting limits costs money and
    # holds secrets: owners only. Sending invoices/reminders is everyday work.
    MESSAGING_MANAGE = "messaging:manage"
    MESSAGES_VIEW = "messages:view"
    MESSAGES_SEND = "messages:send"
    # PaviqBiz plan and billing (Phase 19): what the business pays PaviqLabs. Owners only.
    BILLING_MANAGE = "billing:manage"
    # AI assistant (Phase 20). Each tool it uses still needs that area's own permission.
    ASSISTANT_USE = "assistant:use"


ROLE_PERMISSIONS: dict[Role, frozenset[Permission]] = {
    Role.OWNER: frozenset(Permission),
    # Staff do the day-to-day work but can't archive records or manage the business.
    Role.STAFF: frozenset(
        {
            Permission.ORGANIZATION_VIEW,
            Permission.MEMBERS_VIEW,
            Permission.CUSTOMERS_VIEW,
            Permission.CUSTOMERS_CREATE,
            Permission.CUSTOMERS_UPDATE,
            Permission.PRODUCTS_VIEW,
            Permission.SALES_VIEW,
            Permission.SALES_CREATE,
            Permission.SALES_UPDATE,
            Permission.PAYMENTS_VIEW,
            Permission.PAYMENTS_CREATE,
            Permission.EXPENSES_CREATE,
            Permission.TASKS_USE,
            Permission.INVENTORY_VIEW,
            Permission.INVENTORY_RECEIVE,
            # Chasing dues is everyday work, and staff already see what customers owe.
            Permission.COLLECTIONS_VIEW,
            Permission.COLLECTIONS_MANAGE,
            Permission.MESSAGES_VIEW,
            Permission.MESSAGES_SEND,
            Permission.ASSISTANT_USE,
        }
    ),
}


def has_permission(role: Role, permission: Permission) -> bool:
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def permissions_for(role: Role) -> list[str]:
    return sorted(ROLE_PERMISSIONS.get(role, frozenset()))
