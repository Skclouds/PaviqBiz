"""Builds the dashboard from every module, showing each section only to those allowed to see it."""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.permissions import Permission
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.payment_repository import PaymentRepository
from app.repositories.purchase_repository import PurchaseRepository
from app.repositories.sale_repository import SaleRepository
from app.schemas.dashboard import (
    CashFlowBlock,
    CategoryAmount,
    CustomerDue,
    CustomersBlock,
    DashboardOut,
    DashboardParams,
    DuesBlock,
    ExpensesBlock,
    MethodAmount,
    PayablesBlock,
    PaymentsBlock,
    PeriodOut,
    SalesBlock,
    SupplierDue,
    TopProduct,
    TrendPoint,
)
from app.schemas.expense import ExpenseSummaryParams
from app.schemas.payment import PaymentSummaryParams
from app.schemas.purchase import PurchaseTotalsParams
from app.schemas.sale import SalesSummaryParams
from app.services.context import TenantContext
from app.services.inventory_service import InventoryService
from app.utils.money import business_today, round_money
from app.utils.periods import Period, bucket_starts, resolve_period

WALK_IN = "Walk-in customers"


class DashboardService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.repo = DashboardRepository(db, ctx.organization.id)

    def overview(self, params: DashboardParams) -> DashboardOut:
        today = business_today()
        period = resolve_period(params.period, today)
        can_sales = self.ctx.can(Permission.SALES_VIEW)
        can_payments = self.ctx.can(Permission.PAYMENTS_VIEW)
        # Business-wide expenses (may include salaries) are owner-level information.
        can_expenses = self.ctx.can(Permission.EXPENSES_VIEW_ALL)
        can_purchases = self.ctx.can(Permission.PURCHASES_VIEW)

        payments = self._payments(period) if can_payments else None
        expenses = self._expenses(period) if can_expenses else None
        return DashboardOut(
            period=PeriodOut(
                key=period.key,
                label=period.label,
                date_from=period.date_from,
                date_to=period.date_to,
                previous_from=period.previous_from,
                previous_to=period.previous_to,
                bucket=period.bucket,
            ),
            sales=self._sales(period) if can_sales else None,
            payments=payments,
            expenses=expenses,
            cash_flow=self._cash_flow(period, payments, expenses, can_purchases),
            dues=self._dues() if can_sales else None,
            payables=self._payables() if can_purchases else None,
            customers=self._customers(period) if self.ctx.can(Permission.CUSTOMERS_VIEW) else None,
            inventory=InventoryService(self.db, self.ctx).summary()
            if self.ctx.can(Permission.INVENTORY_VIEW)
            else None,
            top_products=self._top_products(period) if can_sales else None,
            trend=self._trend(period, can_sales, can_payments, can_expenses),
        )

    # ---- sections -----------------------------------------------------------------------

    def _sales(self, period: Period) -> SalesBlock:
        now = self.repo.sales_total(period.date_from, period.date_to)
        before = self.repo.sales_total(period.previous_from, period.previous_to)
        return SalesBlock(
            total=now.total,
            count=now.items,
            average=round_money(now.total / now.items) if now.items else Decimal("0"),
            previous_total=before.total,
            previous_count=before.items,
        )

    def _payments(self, period: Period) -> PaymentsBlock:
        now = self.repo.payments_total(period.date_from, period.date_to)
        before = self.repo.payments_total(period.previous_from, period.previous_to)
        by_method = PaymentRepository(self.db, self.ctx.organization.id).summary(
            PaymentSummaryParams(date_from=period.date_from, date_to=period.date_to)
        )
        return PaymentsBlock(
            received=now.total,
            count=now.items,
            previous_received=before.total,
            by_method=[MethodAmount(method=m, total=total) for m, _, total in by_method],
        )

    def _expenses(self, period: Period) -> ExpensesBlock:
        now = self.repo.expenses_total(period.date_from, period.date_to)
        before = self.repo.expenses_total(period.previous_from, period.previous_to)
        categories = ExpenseRepository(self.db, self.ctx.organization.id).totals_by_category(
            ExpenseSummaryParams(date_from=period.date_from, date_to=period.date_to)
        )
        return ExpensesBlock(
            total=now.total,
            count=now.items,
            previous_total=before.total,
            top_categories=[
                CategoryAmount(category_id=cid, name=name, total=total)
                for cid, name, _, total, _ in categories[:5]
            ],
        )

    def _cash_flow(
        self,
        period: Period,
        payments: PaymentsBlock | None,
        expenses: ExpensesBlock | None,
        can_purchases: bool,
    ) -> CashFlowBlock | None:
        if payments is None or expenses is None:
            return None
        paid = previous_paid = None
        if can_purchases:
            paid = self.repo.supplier_payments_total(period.date_from, period.date_to).total
            previous_paid = self.repo.supplier_payments_total(
                period.previous_from, period.previous_to
            ).total
        cash_out = expenses.total + (paid or 0)
        return CashFlowBlock(
            cash_in=payments.received,
            cash_out=cash_out,
            expenses=expenses.total,
            paid_to_suppliers=paid,
            net=payments.received - cash_out,
            previous_net=payments.previous_received
            - expenses.previous_total
            - (previous_paid or 0),
        )

    def _payables(self) -> PayablesBlock:
        totals = PurchaseRepository(self.db, self.ctx.organization.id).totals(
            PurchaseTotalsParams()
        )
        return PayablesBlock(
            owed=totals.owed,
            overdue=totals.overdue,
            overdue_count=totals.overdue_count,
            top_suppliers=[
                SupplierDue(
                    supplier_id=row.supplier_id,
                    name=row.name,
                    owed=row.owed,
                    overdue=row.overdue,
                )
                for row in self.repo.top_payables(business_today())
            ],
        )

    def _dues(self) -> DuesBlock:
        totals = SaleRepository(self.db, self.ctx.organization.id).totals(SalesSummaryParams())
        return DuesBlock(
            outstanding=totals.outstanding,
            overdue=totals.overdue,
            overdue_count=totals.overdue_count,
            top_customers=[
                CustomerDue(
                    customer_id=row.customer_id,
                    name=row.name if row.customer_id else WALK_IN,
                    outstanding=row.outstanding,
                    overdue=row.overdue,
                )
                for row in self.repo.top_dues(business_today())
            ],
        )

    def _customers(self, period: Period) -> CustomersBlock:
        active, new = self.repo.customer_counts(period.date_from, period.date_to)
        return CustomersBlock(total_active=active, new_in_period=new)

    def _top_products(self, period: Period) -> list[TopProduct]:
        return [
            TopProduct(
                product_id=row.product_id,
                name=row.name,
                unit=row.unit,
                quantity=row.quantity,
                revenue=row.revenue,
            )
            for row in self.repo.top_products(period.date_from, period.date_to)
        ]

    def _trend(
        self, period: Period, can_sales: bool, can_payments: bool, can_expenses: bool
    ) -> list[TrendPoint]:
        args = (period.trend_from, period.trend_to, period.bucket)
        sales = self.repo.sales_series(*args) if can_sales else None
        received = self.repo.payments_series(*args) if can_payments else None
        spent = self.repo.expenses_series(*args) if can_expenses else None
        zero = Decimal("0")
        return [
            TrendPoint(
                start=start,
                sales=sales.get(start, zero) if sales is not None else None,
                received=received.get(start, zero) if received is not None else None,
                expenses=spent.get(start, zero) if spent is not None else None,
            )
            for start in bucket_starts(period)
        ]
