"""Queries for collections (Phase 15): statements, the dues worklist, promises and follow-ups.

Cross-table aggregates, so every query filters on organization_id explicitly. Dues are what's
left on COMPLETED sales (total − amount_paid); payments exclude voided ones.
"""

import uuid
from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, and_, case, func, literal, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.models.collection import CollectionFollowUp, PaymentPromise, PromiseOutcome, PromiseStatus
from app.models.customer import Customer
from app.models.payment import Payment
from app.models.sale import Sale, SaleStatus
from app.repositories.base import escape_like
from app.schemas.collection import CollectionListParams
from app.utils.phone import phone_search_digits


class CollectionRepository:
    def __init__(self, db: Session, organization_id: uuid.UUID) -> None:
        self.db = db
        self.organization_id = organization_id

    # ---- statement ----------------------------------------------------------------------

    def balance_before(self, customer_id: uuid.UUID, day: date) -> Decimal:
        """Billed minus received before `day` (completed sales, non-voided payments)."""
        billed = self.db.scalar(
            select(func.coalesce(func.sum(Sale.total), 0)).where(
                Sale.organization_id == self.organization_id,
                Sale.customer_id == customer_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sale_date < day,
            )
        )
        received = self.db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == self.organization_id,
                Payment.customer_id == customer_id,
                Payment.voided_at.is_(None),
                Payment.payment_date < day,
            )
        )
        return Decimal(billed or 0) - Decimal(received or 0)

    def sales_between(self, customer_id: uuid.UUID, date_from: date, date_to: date) -> list[Any]:
        """(id, invoice_number, sale_date, due_date, total, created_at)."""
        stmt = (
            select(
                Sale.id,
                Sale.invoice_number,
                Sale.sale_date,
                Sale.due_date,
                Sale.total,
                Sale.created_at,
            )  # fmt: skip
            .where(
                Sale.organization_id == self.organization_id,
                Sale.customer_id == customer_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sale_date.between(date_from, date_to),
            )
            .order_by(Sale.sale_date, Sale.number)
        )
        return list(self.db.execute(stmt).all())

    def payments_between(self, customer_id: uuid.UUID, date_from: date, date_to: date) -> list[Any]:
        """(sale_id, invoice_number, payment_date, amount, method, reference, created_at)."""
        stmt = (
            select(
                Payment.sale_id,
                Sale.invoice_number,
                Payment.payment_date,
                Payment.amount,
                Payment.method,
                Payment.reference,
                Payment.created_at,
            )  # fmt: skip
            .join(Sale, Sale.id == Payment.sale_id)
            .where(
                Payment.organization_id == self.organization_id,
                Payment.customer_id == customer_id,
                Payment.voided_at.is_(None),
                Payment.payment_date.between(date_from, date_to),
            )
            .order_by(Payment.payment_date, Payment.created_at)
        )
        return list(self.db.execute(stmt).all())

    def open_invoices(self, customer_id: uuid.UUID) -> list[Any]:
        """(id, invoice_number, sale_date, due_date, total, amount_paid), oldest first."""
        stmt = (
            select(
                Sale.id,
                Sale.invoice_number,
                Sale.sale_date,
                Sale.due_date,
                Sale.total,
                Sale.amount_paid,
            )  # fmt: skip
            .where(
                Sale.organization_id == self.organization_id,
                Sale.customer_id == customer_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.amount_paid < Sale.total,
            )
            .order_by(Sale.sale_date, Sale.number)
        )
        return list(self.db.execute(stmt).all())

    def last_payment_dates(self, customer_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, date]:
        wanted = set(customer_ids)
        if not wanted:
            return {}
        rows = self.db.execute(
            select(Payment.customer_id, func.max(Payment.payment_date))
            .where(
                Payment.organization_id == self.organization_id,
                Payment.customer_id.in_(wanted),
                Payment.voided_at.is_(None),
            )
            .group_by(Payment.customer_id)
        ).all()
        return {cid: day for cid, day in rows if cid is not None}

    # ---- promises -----------------------------------------------------------------------

    def paid_towards(self, promise: PaymentPromise) -> Decimal:
        total = self.db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == self.organization_id,
                Payment.customer_id == promise.customer_id,
                Payment.voided_at.is_(None),
                Payment.payment_date.between(promise.made_on, promise.promised_date),
            )
        )
        return Decimal(total or 0)

    def get_promise(self, promise_id: uuid.UUID) -> PaymentPromise | None:
        return self.db.scalar(
            select(PaymentPromise).where(
                PaymentPromise.organization_id == self.organization_id,
                PaymentPromise.id == promise_id,
            )
        )

    def promises(self, customer_id: uuid.UUID, limit: int = 10) -> list[PaymentPromise]:
        return list(
            self.db.scalars(
                select(PaymentPromise)
                .where(
                    PaymentPromise.organization_id == self.organization_id,
                    PaymentPromise.customer_id == customer_id,
                )
                .order_by(PaymentPromise.created_at.desc())
                .limit(limit)
            )
        )

    def active_promises(self, customer_id: uuid.UUID) -> list[PaymentPromise]:
        return list(
            self.db.scalars(
                select(PaymentPromise)
                .where(
                    PaymentPromise.organization_id == self.organization_id,
                    PaymentPromise.customer_id == customer_id,
                    PaymentPromise.status == PromiseStatus.ACTIVE,
                )
                .order_by(PaymentPromise.created_at.desc())
                .with_for_update(of=PaymentPromise)
            )
        )

    # ---- follow-ups ---------------------------------------------------------------------

    def followups(self, customer_id: uuid.UUID, limit: int = 20) -> list[CollectionFollowUp]:
        return list(
            self.db.scalars(
                select(CollectionFollowUp)
                .where(
                    CollectionFollowUp.organization_id == self.organization_id,
                    CollectionFollowUp.customer_id == customer_id,
                )
                .order_by(CollectionFollowUp.created_at.desc())
                .limit(limit)
            )
        )

    def last_followups(
        self, customer_ids: Iterable[uuid.UUID]
    ) -> dict[uuid.UUID, tuple[datetime, str]]:
        wanted = set(customer_ids)
        if not wanted:
            return {}
        rows = self.db.execute(
            select(
                CollectionFollowUp.customer_id,
                CollectionFollowUp.created_at,
                CollectionFollowUp.kind,
            )
            .ext(distinct_on(CollectionFollowUp.customer_id))
            .where(
                CollectionFollowUp.organization_id == self.organization_id,
                CollectionFollowUp.customer_id.in_(wanted),
            )
            .order_by(CollectionFollowUp.customer_id, CollectionFollowUp.created_at.desc())
        ).all()
        return {cid: (at, kind) for cid, at, kind in rows}

    # ---- worklist -----------------------------------------------------------------------

    def _rows(self, today: date) -> Any:
        """One row per customer who owes money, with their latest active promise and its
        outcome (worked out from payments, like PaymentPromise's rules)."""
        owed = Sale.total - Sale.amount_paid
        overdue = Sale.due_date.is_not(None) & (Sale.due_date < today)
        dues = (
            select(
                Sale.customer_id.label("customer_id"),
                func.sum(owed).label("outstanding"),
                func.coalesce(func.sum(owed).filter(overdue), 0).label("overdue"),
                func.count().label("open_invoices"),
                func.min(Sale.due_date).filter(overdue).label("oldest_due"),
            )
            .where(
                Sale.organization_id == self.organization_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.amount_paid < Sale.total,
                Sale.customer_id.is_not(None),
            )
            .group_by(Sale.customer_id)
            .subquery("dues")
        )
        latest = (
            select(
                PaymentPromise.id,
                PaymentPromise.customer_id,
                PaymentPromise.amount,
                PaymentPromise.made_on,
                PaymentPromise.promised_date,
            )
            .ext(distinct_on(PaymentPromise.customer_id))
            .where(
                PaymentPromise.organization_id == self.organization_id,
                PaymentPromise.status == PromiseStatus.ACTIVE,
            )
            .order_by(PaymentPromise.customer_id, PaymentPromise.created_at.desc())
            .subquery("promise")
        )
        paid = (
            select(func.coalesce(func.sum(Payment.amount), 0))
            .where(
                Payment.organization_id == self.organization_id,
                Payment.customer_id == latest.c.customer_id,
                Payment.voided_at.is_(None),
                Payment.payment_date.between(latest.c.made_on, latest.c.promised_date),
            )
            .correlate(latest)
            .scalar_subquery()
        )
        outcome = case(
            (latest.c.id.is_(None), literal(None)),
            (paid >= latest.c.amount, literal(PromiseOutcome.KEPT.value)),
            (latest.c.promised_date >= today, literal(PromiseOutcome.PENDING.value)),
            else_=literal(PromiseOutcome.BROKEN.value),
        )
        return (
            select(
                Customer.id.label("customer_id"),
                Customer.name.label("name"),
                Customer.phone.label("phone"),
                dues.c.outstanding,
                dues.c.overdue,
                dues.c.open_invoices,
                dues.c.oldest_due,
                latest.c.id.label("promise_id"),
                latest.c.amount.label("promise_amount"),
                latest.c.promised_date.label("promised_date"),
                case((latest.c.id.is_(None), literal(None)), else_=paid).label("paid_towards"),
                outcome.label("outcome"),
            )
            .join(Customer, Customer.id == dues.c.customer_id)
            .outerjoin(latest, latest.c.customer_id == dues.c.customer_id)
            .where(Customer.organization_id == self.organization_id)
            .subquery("rows")
        )

    def worklist(self, params: CollectionListParams, today: date) -> tuple[list[Any], int]:
        rows = self._rows(today)
        conditions: list[ColumnElement[bool]] = []
        if params.view == "overdue":
            conditions.append(rows.c.overdue > 0)
        elif params.view == "due_today":
            conditions.append(
                and_(rows.c.outcome == PromiseOutcome.PENDING.value, rows.c.promised_date == today)
            )
        elif params.view == "promised":
            conditions.append(rows.c.outcome == PromiseOutcome.PENDING.value)
        elif params.view == "broken":
            conditions.append(rows.c.outcome == PromiseOutcome.BROKEN.value)
        if params.q:
            matches: list[ColumnElement[bool]] = [
                rows.c.name.ilike(f"%{escape_like(params.q)}%", escape="\\")
            ]
            if digits := phone_search_digits(params.q):
                matches.append(rows.c.phone.contains(digits, autoescape=True))
            conditions.append(or_(*matches))

        order = {
            "-overdue": (rows.c.overdue.desc(), rows.c.outstanding.desc(), rows.c.name),
            "-outstanding": (rows.c.outstanding.desc(), rows.c.name),
            "-days_late": (rows.c.oldest_due.asc().nulls_last(), rows.c.outstanding.desc()),
            "name": (func.lower(rows.c.name), rows.c.customer_id),
        }[params.sort]
        stmt = select(rows).where(*conditions)
        total = self.db.scalar(select(func.count()).select_from(stmt.subquery()))
        page = self.db.execute(
            stmt.order_by(*order, rows.c.customer_id)
            .offset((params.page - 1) * params.page_size)
            .limit(params.page_size)
        ).all()
        return list(page), int(total or 0)

    def summary(self, today: date) -> Any:
        rows = self._rows(today)
        pending = rows.c.outcome == PromiseOutcome.PENDING.value
        due_today = pending & (rows.c.promised_date == today)
        return self.db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(rows.c.outstanding), 0),
                func.coalesce(func.sum(rows.c.overdue), 0),
                func.count().filter(rows.c.overdue > 0),
                func.coalesce(
                    func.sum(rows.c.promise_amount - rows.c.paid_towards).filter(pending), 0
                ),
                func.count().filter(due_today),
                func.coalesce(func.sum(rows.c.promise_amount).filter(due_today), 0),
                func.count().filter(rows.c.outcome == PromiseOutcome.BROKEN.value),
            )
        ).one()
