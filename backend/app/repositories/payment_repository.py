import uuid
from decimal import Decimal

from sqlalchemy import ColumnElement, String, cast, func, or_, select

from app.models.customer import Customer
from app.models.payment import Payment, PaymentMethod
from app.models.sale import Sale
from app.repositories.base import TenantRepository, escape_like
from app.schemas.payment import PaymentListParams, PaymentSummaryParams


class PaymentRepository(TenantRepository[Payment]):
    model = Payment

    def search(self, params: PaymentListParams) -> tuple[list[Payment], int]:
        stmt = self.scoped().where(*self._conditions(params))
        if not params.include_voided:
            stmt = stmt.where(Payment.voided_at.is_(None))
        if params.method:
            stmt = stmt.where(Payment.method == params.method)
        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            # Plain joins for filtering; the eager loads use their own aliases, so no clash.
            stmt = stmt.join(Sale, Sale.id == Payment.sale_id).outerjoin(
                Customer, Customer.id == Payment.customer_id
            )
            conditions: list[ColumnElement[bool]] = [
                Customer.name.ilike(pattern, escape="\\"),
                Payment.reference.ilike(pattern, escape="\\"),
            ]
            digits = params.q.upper().removeprefix("S").lstrip("-").lstrip("0")
            if digits.isdigit():
                conditions.append(cast(Sale.number, String) == digits)
            stmt = stmt.where(or_(*conditions))
        stmt = stmt.order_by(Payment.payment_date.desc(), Payment.created_at.desc())
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def summary(self, params: PaymentSummaryParams) -> list[tuple[PaymentMethod, int, Decimal]]:
        """(method, count, total) for non-voided payments, largest total first."""
        stmt = (
            select(Payment.method, func.count(), func.sum(Payment.amount))
            .where(
                Payment.organization_id == self.organization_id,
                Payment.voided_at.is_(None),
                *self._conditions(params),
            )
            .group_by(Payment.method)
        )
        rows = self.db.execute(stmt).all()
        return sorted(
            ((method, int(count), Decimal(total)) for method, count, total in rows),
            key=lambda row: row[2],
            reverse=True,
        )

    def active_total_for_sale(self, sale_id: uuid.UUID) -> Decimal:
        total = self.db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == self.organization_id,
                Payment.sale_id == sale_id,
                Payment.voided_at.is_(None),
            )
        )
        return Decimal(total or 0)

    @staticmethod
    def _conditions(params: PaymentListParams | PaymentSummaryParams) -> list[ColumnElement[bool]]:
        conditions: list[ColumnElement[bool]] = []
        if params.customer_id:
            conditions.append(Payment.customer_id == params.customer_id)
        if params.date_from:
            conditions.append(Payment.payment_date >= params.date_from)
        if params.date_to:
            conditions.append(Payment.payment_date <= params.date_to)
        return conditions
