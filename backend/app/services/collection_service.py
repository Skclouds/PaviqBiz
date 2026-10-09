"""Collections (Phase 15): customer statements, promises to pay, reminders and follow-ups.

A promise's outcome is never stored: it is worked out from the customer's payments dated from
the day it was made through the promised date (kept once they cover the amount, broken once the
date has passed without that). Reminder messages are prepared here and sent by the person.
"""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, FieldValidationError, NotFoundError
from app.core.permissions import Role
from app.models.collection import (
    CollectionFollowUp,
    PaymentPromise,
    PromiseOutcome,
    PromiseStatus,
)
from app.models.customer import Customer
from app.models.notification import NotificationKind
from app.models.organization import OrganizationMember
from app.models.payment import PaymentMethod
from app.repositories.collection_repository import CollectionRepository
from app.repositories.customer_repository import CustomerRepository
from app.schemas.collection import (
    Ageing,
    CollectionListParams,
    CollectionRow,
    CollectionsSummary,
    CustomerCollectionsOut,
    FollowUpIn,
    FollowUpOut,
    OpenInvoice,
    PromiseIn,
    PromiseOut,
    ReminderOut,
    RowPromise,
    StatementCustomer,
    StatementEntry,
    StatementOut,
    StatementParams,
)
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.notification_service import notify
from app.utils.dates import format_date_short
from app.utils.money import business_today
from app.utils.periods import financial_year_start
from app.utils.reminders import InvoiceDue, PendingPromise, build_reminder, inr, whatsapp_number

logger = logging.getLogger("app.collections")

MAX_STATEMENT_DAYS = 3 * 366
MAX_PROMISE_DAYS = 366
BROKEN_ALERT_WINDOW = timedelta(days=7)  # don't alert about promises missed long ago
ZERO = Decimal("0.00")

METHOD_LABEL = {
    PaymentMethod.CASH: "Cash",
    PaymentMethod.UPI: "UPI",
    PaymentMethod.CARD: "Card",
    PaymentMethod.BANK_TRANSFER: "Bank transfer",
    PaymentMethod.CHEQUE: "Cheque",
    PaymentMethod.OTHER: "Other",
}


def promise_outcome(promise: PaymentPromise, paid: Decimal, today: date) -> PromiseOutcome:
    if promise.status == PromiseStatus.CANCELLED:
        return PromiseOutcome.CANCELLED
    if paid >= promise.amount:
        return PromiseOutcome.KEPT
    if promise.promised_date >= today:
        return PromiseOutcome.PENDING
    return PromiseOutcome.BROKEN


def days_overdue(due_date: date | None, today: date) -> int | None:
    return (today - due_date).days if due_date and due_date < today else None


def open_invoices_for(
    repo: CollectionRepository, customer_id: uuid.UUID, today: date
) -> list[OpenInvoice]:
    return [
        OpenInvoice(
            sale_id=sale_id,
            invoice_number=number,
            sale_date=sale_date,
            due_date=due,
            total=total,
            paid=paid,
            balance=total - paid,
            days_overdue=days_overdue(due, today),
        )
        for sale_id, number, sale_date, due, total, paid in repo.open_invoices(customer_id)
    ]


def ageing_of(invoices: list[OpenInvoice]) -> Ageing:
    buckets = {"not_due": ZERO, "d1_30": ZERO, "d31_60": ZERO, "d61_90": ZERO, "over_90": ZERO}
    for invoice in invoices:
        late = invoice.days_overdue
        key = (
            "not_due"
            if not late
            else "d1_30"
            if late <= 30
            else "d31_60"
            if late <= 60
            else "d61_90"
            if late <= 90
            else "over_90"
        )
        buckets[key] += invoice.balance
    return Ageing(**buckets)


def build_statement(
    repo: CollectionRepository, customer: Customer, date_from: date, date_to: date, today: date
) -> StatementOut:
    """The statement of account for a period (also used by the worker to send it)."""
    opening = repo.balance_before(customer.id, date_from)
    events: list[tuple[tuple[date, int, datetime], StatementEntry]] = []
    for sale_id, number, sale_date, due, total, created in repo.sales_between(
        customer.id, date_from, date_to
    ):
        description = "Invoice" + (f", due {format_date_short(due)}" if due else "")
        events.append(
            (
                (sale_date, 0, created),
                StatementEntry(
                    date=sale_date,
                    kind="sale",
                    reference=number,
                    description=description,
                    sale_id=sale_id,
                    debit=total,
                    credit=None,
                    balance=ZERO,
                ),
            )
        )
    for (
        sale_id,
        number,
        paid_on,
        amount,
        method,
        reference,
        created,
    ) in repo.payments_between(customer.id, date_from, date_to):
        description = f"Payment received ({METHOD_LABEL[PaymentMethod(method)]}" + (
            f", ref {reference})" if reference else ")"
        )
        events.append(
            (
                (paid_on, 1, created),
                StatementEntry(
                    date=paid_on,
                    kind="payment",
                    reference=number,
                    description=description,
                    sale_id=sale_id,
                    debit=None,
                    credit=amount,
                    balance=ZERO,
                ),
            )
        )
    events.sort(key=lambda event: event[0])

    balance = opening
    billed = received = ZERO
    entries: list[StatementEntry] = []
    for _, entry in events:
        billed += entry.debit or ZERO
        received += entry.credit or ZERO
        balance += (entry.debit or ZERO) - (entry.credit or ZERO)
        entries.append(entry.model_copy(update={"balance": balance}))

    open_invoices = open_invoices_for(repo, customer.id, today)
    return StatementOut(
        customer=StatementCustomer.model_validate(customer),
        date_from=date_from,
        date_to=date_to,
        as_of=today,
        opening_balance=opening,
        total_billed=billed,
        total_received=received,
        closing_balance=balance,
        entries=entries,
        open_invoices=open_invoices,
        ageing=ageing_of(open_invoices),
        outstanding=sum((i.balance for i in open_invoices), ZERO),
    )


class CollectionService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.repo = CollectionRepository(db, ctx.organization.id)
        self.customers = CustomerRepository(db, ctx.organization.id)

    # ---- statement ----------------------------------------------------------------------

    def statement(self, customer_id: uuid.UUID, params: StatementParams) -> StatementOut:
        customer = self._customer(customer_id)
        today = business_today()
        date_to = params.date_to or today
        date_from = params.date_from or financial_year_start(date_to)
        if date_to < date_from:
            raise FieldValidationError([("date_to", "Must be on or after the start date")])
        if (date_to - date_from).days + 1 > MAX_STATEMENT_DAYS:
            raise FieldValidationError([("date_from", "Pick a range of up to 3 years")])

        return build_statement(self.repo, customer, date_from, date_to, today)

    def _open_invoices(self, customer_id: uuid.UUID, today: date) -> list[OpenInvoice]:
        return open_invoices_for(self.repo, customer_id, today)

    # ---- the customer's collections card ------------------------------------------------

    def overview(self, customer_id: uuid.UUID) -> CustomerCollectionsOut:
        customer = self._customer(customer_id)
        today = business_today()
        invoices = self._open_invoices(customer.id, today)
        overdue = [i for i in invoices if i.days_overdue]
        promises = [self._promise_view(p, today) for p in self.repo.promises(customer.id)]
        active = next((p for p in promises if p.status == PromiseStatus.ACTIVE), None)
        return CustomerCollectionsOut(
            customer_id=customer.id,
            outstanding=sum((i.balance for i in invoices), ZERO),
            overdue=sum((i.balance for i in overdue), ZERO),
            open_invoices=len(invoices),
            overdue_invoices=len(overdue),
            days_late=max((i.days_overdue or 0 for i in overdue), default=None),
            last_payment_date=self.repo.last_payment_dates([customer.id]).get(customer.id),
            promise=active,
            promises=promises,
            followups=[self._followup_view(f) for f in self.repo.followups(customer.id)],
        )

    # ---- promises -----------------------------------------------------------------------

    def create_promise(self, customer_id: uuid.UUID, data: PromiseIn) -> PromiseOut:
        customer = self._customer(customer_id)
        today = business_today()
        outstanding = sum((i.balance for i in self._open_invoices(customer.id, today)), ZERO)
        errors: list[tuple[str, str]] = []
        if outstanding <= 0:
            raise ConflictError(
                f"{customer.name} doesn't owe anything right now.", code="NOTHING_OWED"
            )
        if data.amount > outstanding:
            errors.append(("amount", f"More than they owe ({inr(outstanding)})"))
        if data.promised_date < today:
            errors.append(("promised_date", "Can't be in the past"))
        elif data.promised_date > today + timedelta(days=MAX_PROMISE_DAYS):
            errors.append(("promised_date", "Pick a date within a year"))
        if errors:
            raise FieldValidationError(errors)

        # A new promise replaces any that are still pending (kept/broken ones stay as history).
        for old in self.repo.active_promises(customer.id):
            if promise_outcome(old, self.repo.paid_towards(old), today) == PromiseOutcome.PENDING:
                old.status = PromiseStatus.CANCELLED
                old.cancelled_at = datetime.now(UTC)
                old.cancel_reason = "Replaced by a new promise"

        promise = PaymentPromise(
            organization_id=self.ctx.organization.id,
            customer_id=customer.id,
            amount=data.amount,
            made_on=today,
            promised_date=data.promised_date,
            note=data.note,
            status=PromiseStatus.ACTIVE,
            created_by_id=self.ctx.user.id,
        )
        self.db.add(promise)
        self.db.flush()
        self._record(
            "promise.created",
            customer,
            {"amount": str(data.amount), "promised_date": data.promised_date.isoformat()},
        )
        self.db.commit()
        return self._promise_view(promise, today)

    def cancel_promise(self, promise_id: uuid.UUID, reason: str | None) -> PromiseOut:
        promise = self.repo.get_promise(promise_id)  # None for other businesses' promises
        if promise is None:
            raise NotFoundError("Promise not found", code="PROMISE_NOT_FOUND")
        today = business_today()
        if promise.status == PromiseStatus.ACTIVE:
            if promise_outcome(promise, self.repo.paid_towards(promise), today) == (
                PromiseOutcome.KEPT
            ):
                raise ConflictError("This promise was kept.", code="PROMISE_KEPT")
            promise.status = PromiseStatus.CANCELLED
            promise.cancelled_at = datetime.now(UTC)
            promise.cancel_reason = reason or "Withdrawn"
            customer = self._customer(promise.customer_id)
            self._record("promise.cancelled", customer, {"amount": str(promise.amount)})
            self.db.commit()
        return self._promise_view(promise, today)

    def _promise_view(self, promise: PaymentPromise, today: date) -> PromiseOut:
        paid = self.repo.paid_towards(promise)
        return PromiseOut(
            id=promise.id,
            customer_id=promise.customer_id,
            amount=promise.amount,
            made_on=promise.made_on,
            promised_date=promise.promised_date,
            note=promise.note,
            status=promise.status,
            outcome=promise_outcome(promise, paid, today),
            paid_towards=min(paid, promise.amount),
            created_by_name=promise.created_by.full_name if promise.created_by else None,
            created_at=promise.created_at,
            cancelled_at=promise.cancelled_at,
            cancel_reason=promise.cancel_reason,
        )

    # ---- follow-ups and reminders -------------------------------------------------------

    def log_followup(self, customer_id: uuid.UUID, data: FollowUpIn) -> FollowUpOut:
        customer = self._customer(customer_id)
        followup = CollectionFollowUp(
            organization_id=self.ctx.organization.id,
            customer_id=customer.id,
            kind=data.kind,
            note=data.note,
            created_by_id=self.ctx.user.id,
        )
        self.db.add(followup)
        self.db.flush()
        # The kind only: notes can hold personal details.
        self._record("collection.followup", customer, {"kind": data.kind.value})
        self.db.commit()
        self.db.refresh(followup)
        return self._followup_view(followup)

    @staticmethod
    def _followup_view(followup: CollectionFollowUp) -> FollowUpOut:
        return FollowUpOut(
            id=followup.id,
            kind=followup.kind,
            note=followup.note,
            created_by_name=followup.created_by.full_name if followup.created_by else None,
            created_at=followup.created_at,
        )

    def reminder(self, customer_id: uuid.UUID, tone: str) -> ReminderOut:
        customer = self._customer(customer_id)
        today = business_today()
        invoices = self._open_invoices(customer.id, today)
        if not invoices:
            raise ConflictError(
                f"{customer.name} doesn't owe anything right now.", code="NOTHING_OWED"
            )
        active = next(
            (
                p
                for p in self.repo.promises(customer.id)
                if p.status == PromiseStatus.ACTIVE
                and promise_outcome(p, self.repo.paid_towards(p), today) == PromiseOutcome.PENDING
            ),
            None,
        )
        org = self.ctx.organization
        message = build_reminder(
            tone=tone,
            customer_name=customer.name,
            business_name=org.name,
            invoices=[
                InvoiceDue(i.invoice_number, i.sale_date, i.due_date, i.balance, i.days_overdue)
                for i in invoices
            ],
            payment_details=org.bank_details,
            promise=PendingPromise(active.amount, active.promised_date) if active else None,
        )
        return ReminderOut(
            tone="firm" if tone == "firm" else "friendly",
            message=message,
            phone=customer.phone,
            whatsapp_number=whatsapp_number(customer.phone),
            outstanding=sum((i.balance for i in invoices), ZERO),
            overdue=sum((i.balance for i in invoices if i.days_overdue), ZERO),
        )

    # ---- worklist -----------------------------------------------------------------------

    def worklist(self, params: CollectionListParams) -> PaginatedResponse[CollectionRow]:
        today = business_today()
        rows, total = self.repo.worklist(params, today)
        ids = [r.customer_id for r in rows]
        last_paid = self.repo.last_payment_dates(ids)
        last_followup = self.repo.last_followups(ids)
        data = [
            CollectionRow(
                customer_id=r.customer_id,
                name=r.name,
                phone=r.phone,
                outstanding=r.outstanding,
                overdue=r.overdue,
                open_invoices=int(r.open_invoices),
                days_late=days_overdue(r.oldest_due, today),
                last_payment_date=last_paid.get(r.customer_id),
                last_followup_at=last_followup[r.customer_id][0]
                if r.customer_id in last_followup
                else None,
                last_followup_kind=last_followup[r.customer_id][1]
                if r.customer_id in last_followup
                else None,
                promise=RowPromise(
                    id=r.promise_id,
                    amount=r.promise_amount,
                    promised_date=r.promised_date,
                    outcome=PromiseOutcome(r.outcome),
                    paid_towards=min(Decimal(r.paid_towards), r.promise_amount),
                )
                if r.promise_id
                else None,
            )
            for r in rows
        ]
        return PaginatedResponse(
            data=data,
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def summary(self) -> CollectionsSummary:
        row = self.repo.summary(business_today())
        return CollectionsSummary(
            customers_owing=int(row[0]),
            outstanding=Decimal(row[1]),
            overdue=Decimal(row[2]),
            overdue_customers=int(row[3]),
            promised_pending=max(Decimal(row[4]), ZERO),
            promises_due_today=int(row[5]),
            promises_due_today_amount=Decimal(row[6]),
            broken_promises=int(row[7]),
        )

    # ---- helpers ------------------------------------------------------------------------

    def _customer(self, customer_id: uuid.UUID) -> Customer:
        customer = self.customers.get(customer_id)  # None for other businesses' customers
        if customer is None:
            raise NotFoundError("Customer not found", code="CUSTOMER_NOT_FOUND")
        return customer

    def _record(self, action: str, customer: Customer, details: dict[str, object]) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="customer",
            entity_id=customer.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )


# ---- worker: promise alerts (runs daily, all businesses) -----------------------------------


def _recipients(db: Session, promise: PaymentPromise) -> list[uuid.UUID]:
    """Whoever recorded the promise, if still in the business; otherwise the owners."""
    members = db.execute(
        select(OrganizationMember.user_id, OrganizationMember.role).where(
            OrganizationMember.organization_id == promise.organization_id
        )
    ).all()
    if promise.created_by_id and any(uid == promise.created_by_id for uid, _ in members):
        return [promise.created_by_id]
    return [uid for uid, role in members if role == Role.OWNER]


def dispatch_promise_alerts(db: Session, now: datetime) -> int:
    """In-app alerts for promises due today (not yet kept) and promises missed yesterday or in
    the last week. Each alert goes out once (due_alerted_at / broken_alerted_at)."""
    today = business_today()
    promises = db.scalars(
        select(PaymentPromise)
        .where(
            PaymentPromise.status == PromiseStatus.ACTIVE,
            or_(
                (PaymentPromise.promised_date == today) & PaymentPromise.due_alerted_at.is_(None),
                PaymentPromise.promised_date.between(today - BROKEN_ALERT_WINDOW, today)
                & (PaymentPromise.promised_date < today)
                & PaymentPromise.broken_alerted_at.is_(None),
            ),
        )
        .with_for_update(skip_locked=True, of=PaymentPromise)
    ).all()
    sent = 0
    for promise in promises:
        repo = CollectionRepository(db, promise.organization_id)
        outcome = promise_outcome(promise, repo.paid_towards(promise), today)
        customer = db.get(Customer, promise.customer_id)
        missed = promise.promised_date < today
        if missed:
            promise.broken_alerted_at = now
        else:
            promise.due_alerted_at = now
        if outcome not in (PromiseOutcome.PENDING, PromiseOutcome.BROKEN) or customer is None:
            continue
        amount = inr(promise.amount)
        for user_id in _recipients(db, promise):
            notify(
                db,
                organization_id=promise.organization_id,
                user_id=user_id,
                kind=NotificationKind.PROMISE_BROKEN if missed else NotificationKind.PROMISE_DUE,
                title=(
                    f"Missed: {customer.name} promised {amount}"
                    if missed
                    else f"{customer.name} promised {amount} today"
                ),
                body=(
                    f"Promised for {format_date_short(promise.promised_date)}. Follow up or "
                    "record a new promise."
                    if missed
                    else "Check whether it came in, or send a reminder."
                ),
                link=f"/customers/{customer.id}",
                entity_type="customer",
                entity_id=customer.id,
            )
            sent += 1
    db.commit()
    if sent:
        logger.info("promise_alerts_sent", extra={"count": sent})
    return sent
