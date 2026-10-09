"""Payments against sales: recording, voiding, and keeping each sale's amount_paid correct."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, FieldValidationError, NotFoundError
from app.models.payment import Payment, PaymentMethod
from app.models.sale import Sale, SaleStatus
from app.repositories.payment_repository import PaymentRepository
from app.repositories.sale_repository import SaleRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.payment import (
    MethodTotal,
    PaymentIn,
    PaymentListParams,
    PaymentOut,
    PaymentsSummary,
    PaymentSummaryParams,
)
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.utils.money import business_today

METHOD_LABEL = {
    PaymentMethod.CASH: "cash",
    PaymentMethod.UPI: "UPI",
    PaymentMethod.CARD: "card",
    PaymentMethod.BANK_TRANSFER: "bank transfer",
    PaymentMethod.CHEQUE: "cheque",
    PaymentMethod.OTHER: "other",
}


class PaymentService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.payments = PaymentRepository(db, ctx.organization.id)
        self.sales = SaleRepository(db, ctx.organization.id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: PaymentListParams) -> PaginatedResponse[PaymentOut]:
        items, total = self.payments.search(params)
        return PaginatedResponse(
            data=[PaymentOut.model_validate(p) for p in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def summary(self, params: PaymentSummaryParams) -> PaymentsSummary:
        rows = self.payments.summary(params)
        return PaymentsSummary(
            count=sum(count for _, count, _ in rows),
            total=sum((total for _, _, total in rows), Decimal("0.00")),
            by_method=[MethodTotal(method=m, count=c, total=t) for m, c, t in rows],
        )

    # ---- commands -----------------------------------------------------------------------

    def record(self, sale_id: uuid.UUID, data: PaymentIn) -> Sale:
        sale = self.sales.get_for_update(sale_id)
        if sale is None:
            raise NotFoundError("Sale not found", code="SALE_NOT_FOUND")
        self.add(
            sale,
            amount=data.amount,
            payment_date=data.payment_date or business_today(),
            method=data.method,
            reference=data.reference,
            notes=data.notes,
        )
        self.db.commit()
        return sale

    def add(
        self,
        sale: Sale,
        *,
        amount: Decimal,
        payment_date: date,
        method: PaymentMethod,
        reference: str | None = None,
        notes: str | None = None,
        field_prefix: str = "",
    ) -> Payment:
        """Validates and adds a payment to a sale the caller has locked. Does not commit, so a
        new sale and its counter payment can be saved in one transaction."""
        if sale.status == SaleStatus.CANCELLED:
            raise ConflictError("A cancelled sale can't take payments.", code="SALE_CANCELLED")

        errors: list[tuple[str, str]] = []
        if amount > sale.balance_due:
            errors.append(
                (
                    f"{field_prefix}amount",
                    f"More than the balance due (₹{sale.balance_due:,.2f})"
                    if sale.balance_due > 0
                    else "This sale is already fully paid",
                )
            )
        if payment_date < sale.sale_date:
            errors.append((f"{field_prefix}payment_date", "Can't be before the sale date"))
        if payment_date > business_today():
            errors.append((f"{field_prefix}payment_date", "Can't be in the future"))
        if errors:
            raise FieldValidationError(errors)

        payment = Payment(
            organization_id=self.ctx.organization.id,
            customer_id=sale.customer_id,
            payment_date=payment_date,
            amount=amount,
            method=method,
            reference=reference,
            notes=notes,
            created_by_id=self.ctx.user.id,
        )
        sale.payments.append(payment)
        self.db.flush()
        self._refresh_amount_paid(sale)
        self._record(
            "payment.recorded",
            sale,
            {
                "payment_id": str(payment.id),
                "amount": str(amount),
                "method": METHOD_LABEL[method],
                "number": sale.display_number,
            },
        )
        return payment

    def get(self, payment_id: uuid.UUID) -> Payment:
        payment = self.payments.get(payment_id)  # None for other businesses' payments
        if payment is None:
            raise NotFoundError("Payment not found", code="PAYMENT_NOT_FOUND")
        return payment

    def void(self, payment_id: uuid.UUID, reason: str) -> Sale:
        payment = self.payments.get(payment_id)
        if payment is None:
            raise NotFoundError("Payment not found", code="PAYMENT_NOT_FOUND")
        sale = self.sales.get_for_update(payment.sale_id)
        if sale is None:  # can't happen (same organization + FK), but never trust it blindly
            raise NotFoundError("Sale not found", code="SALE_NOT_FOUND")
        if payment.voided_at is None:
            payment.voided_at = datetime.now(UTC)
            payment.void_reason = reason
            self.db.flush()
            self._refresh_amount_paid(sale)
            self._record(
                "payment.voided",
                sale,
                {
                    "payment_id": str(payment.id),
                    "amount": str(payment.amount),
                    "number": sale.display_number,
                },
            )
            self.db.commit()
        return sale

    # ---- helpers ------------------------------------------------------------------------

    def _refresh_amount_paid(self, sale: Sale) -> None:
        """amount_paid is always recomputed from the payments, never adjusted incrementally."""
        sale.amount_paid = self.payments.active_total_for_sale(sale.id)
        self.db.flush()

    def _record(self, action: str, sale: Sale, details: dict[str, object]) -> None:
        # Logged against the sale, so the sale's history shows its payments.
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="sale",
            entity_id=sale.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
