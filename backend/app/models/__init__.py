"""ORM models. Import every model module here so Alembic autogenerate can see it."""

from app.core.database import Base
from app.models.account_token import AccountToken, TokenPurpose
from app.models.activity_log import ActivityLog
from app.models.assistant import (
    ActionKind,
    ActionStatus,
    AssistantAction,
    AssistantConversation,
    AssistantMessage,
    AssistantRole,
)
from app.models.auth_session import AuthSession
from app.models.billing import (
    BillingCycle,
    BillingInvoiceCounter,
    BillingPayment,
    BillingPaymentStatus,
    BillingProvider,
    Plan,
    Subscription,
    SubscriptionStatus,
)
from app.models.collection import (
    CollectionFollowUp,
    FollowUpKind,
    PaymentPromise,
    PromiseOutcome,
    PromiseStatus,
)
from app.models.customer import Customer
from app.models.data_import import ImportBatch, ImportKind, ImportStatus
from app.models.email_message import EmailMessage, EmailStatus
from app.models.expense import Expense, ExpenseCategory
from app.models.inventory import InventoryTransaction, StockMovement
from app.models.job import Job, JobStatus, ScheduledRun, WorkerHeartbeat
from app.models.messaging import (
    CustomerMessage,
    MessageChannel,
    MessageKind,
    MessageStatus,
    MessagingSettings,
)
from app.models.notification import Notification, NotificationKind
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentMethod
from app.models.platform import PlatformAdmin, PlatformAuditLog
from app.models.product import Product
from app.models.purchase import Purchase, PurchaseItem, PurchaseStatus, SupplierPayment
from app.models.sale import Sale, SaleItem
from app.models.supplier import Supplier
from app.models.task import Task, TaskPriority, TaskStatus
from app.models.user import User

__all__ = [
    "AccountToken",
    "ActionKind",
    "ActionStatus",
    "AssistantAction",
    "AssistantConversation",
    "AssistantMessage",
    "AssistantRole",
    "ActivityLog",
    "AuthSession",
    "Base",
    "BillingCycle",
    "BillingInvoiceCounter",
    "BillingPayment",
    "BillingPaymentStatus",
    "BillingProvider",
    "CollectionFollowUp",
    "Customer",
    "ImportBatch",
    "ImportKind",
    "ImportStatus",
    "CustomerMessage",
    "EmailMessage",
    "EmailStatus",
    "Expense",
    "ExpenseCategory",
    "FollowUpKind",
    "InventoryTransaction",
    "Job",
    "MessageChannel",
    "MessageKind",
    "MessageStatus",
    "MessagingSettings",
    "JobStatus",
    "Organization",
    "Notification",
    "NotificationKind",
    "OrganizationMember",
    "PaymentPromise",
    "Plan",
    "PlatformAdmin",
    "PlatformAuditLog",
    "Payment",
    "PaymentMethod",
    "PromiseOutcome",
    "PromiseStatus",
    "Product",
    "Purchase",
    "PurchaseItem",
    "PurchaseStatus",
    "Sale",
    "SaleItem",
    "ScheduledRun",
    "StockMovement",
    "Subscription",
    "SubscriptionStatus",
    "Supplier",
    "SupplierPayment",
    "Task",
    "TaskPriority",
    "TaskStatus",
    "TokenPurpose",
    "User",
    "WorkerHeartbeat",
]
