"""Purchase bills (Phase 14): recording a supplier's bill brings its goods into stock, updates
cost prices and records the GST paid (input tax). Bills can be edited or cancelled only while no
payment is recorded against them; payments are voided, never deleted."""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, FieldValidationError, NotFoundError
from app.models.payment import PaymentMethod
from app.models.purchase import Purchase, PurchaseItem, PurchaseStatus, SupplierPayment
from app.models.supplier import Supplier
from app.repositories.activity_log_repository import ActivityLogRepository
from app.repositories.product_repository import ProductRepository
from app.repositories.purchase_repository import PurchaseRepository
from app.repositories.supplier_repository import SupplierRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.organization import ActivityOut
from app.schemas.purchase import (
    PurchaseIn,
    PurchaseListParams,
    PurchasePreviewItemOut,
    PurchasePreviewOut,
    PurchaseSummaryOut,
    PurchaseTotals,
    PurchaseTotalsParams,
    SupplierPaymentIn,
)
from app.services.activity_service import activity_views, record_activity
from app.services.context import TenantContext
from app.services.inventory_service import InventoryService
from app.services.payment_service import METHOD_LABEL
from app.utils.gst import SupplyType, business_state_code, split_tax, supply_type
from app.utils.money import ZERO, business_today, calculate_line

ENTITY = "purchase"
MAX_TOTAL = Decimal("9999999999.99")


@dataclass(frozen=True)
class BuiltPurchase:
    items: list[PurchaseItem]
    subtotal: Decimal
    discount_total: Decimal
    tax_total: Decimal
    total: Decimal


class PurchaseService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        org_id = ctx.organization.id
        self.purchases = PurchaseRepository(db, org_id)
        self.suppliers = SupplierRepository(db, org_id)
        self.products = ProductRepository(db, org_id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: PurchaseListParams) -> PaginatedResponse[PurchaseSummaryOut]:
        items, total = self.purchases.search(params)
        return PaginatedResponse(
            data=[PurchaseSummaryOut.model_validate(p) for p in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def totals(self, params: PurchaseTotalsParams) -> PurchaseTotals:
        row = self.purchases.totals(params)
        return PurchaseTotals(
            count=row.bill_count,
            total=row.total,
            tax=row.tax,
            paid=row.paid,
            balance_due=row.owed,
            overdue=row.overdue,
            overdue_count=row.overdue_count,
        )

    def get(self, purchase_id: uuid.UUID) -> Purchase:
        purchase = self.purchases.get_with_payments(purchase_id)
        if purchase is None:
            raise NotFoundError("Purchase bill not found", code="PURCHASE_NOT_FOUND")
        return purchase

    def activity(self, purchase_id: uuid.UUID) -> list[ActivityOut]:
        self.get(purchase_id)
        rows = ActivityLogRepository(self.db).list_for_entity(
            self.ctx.organization.id, ENTITY, purchase_id
        )
        return activity_views(rows)

    # ---- bills --------------------------------------------------------------------------

    def create(self, data: PurchaseIn) -> Purchase:
        supplier = self._resolve_supplier(data.supplier_id)
        bill_date = data.bill_date or business_today()
        self._check_dates(bill_date)
        if data.bill_number:
            self._ensure_bill_number_free(supplier, data.bill_number)
        kind, supplier_code = self._supply(supplier)
        built = self._build(data, kind)
        purchase = Purchase(
            organization_id=self.ctx.organization.id,
            number=self.purchases.next_number(),
            supplier_id=supplier.id,
            bill_number=data.bill_number,
            bill_date=bill_date,
            due_date=data.due_date,
            status=PurchaseStatus.COMPLETED,
            subtotal=built.subtotal,
            discount_total=built.discount_total,
            tax_total=built.tax_total,
            total=built.total,
            amount_paid=ZERO,
            supply_type=kind,
            supplier_gstin=supplier.gstin,
            supplier_state_code=supplier_code,
            notes=data.notes,
            items=built.items,
            created_by_id=self.ctx.user.id,
        )
        purchase.supplier = supplier
        self.db.add(purchase)
        self._flush_guarding_bill_number()
        self._record(
            "purchase.created",
            purchase,
            {"number": purchase.display_number, "total": str(purchase.total)},
        )
        InventoryService(self.db, self.ctx).apply_purchase(purchase)
        if data.payment:
            self._add_payment(
                purchase,
                amount=data.payment.amount or purchase.total,
                payment_date=purchase.bill_date,
                method=data.payment.method,
                reference=data.payment.reference,
                field_prefix="payment.",
            )
        self.db.commit()
        return purchase

    def preview(self, data: PurchaseIn) -> PurchasePreviewOut:
        """The totals and GST split `create` would save, without saving anything."""
        supplier = self._resolve_supplier(data.supplier_id)
        kind, _ = self._supply(supplier)
        built = self._build(data, kind)
        return PurchasePreviewOut(
            supply_type=kind,
            items=[PurchasePreviewItemOut.model_validate(item) for item in built.items],
            subtotal=built.subtotal,
            discount_total=built.discount_total,
            tax_total=built.tax_total,
            cgst_total=sum((i.cgst_amount for i in built.items), ZERO),
            sgst_total=sum((i.sgst_amount for i in built.items), ZERO),
            igst_total=sum((i.igst_amount for i in built.items), ZERO),
            total=built.total,
        )

    def replace(self, purchase_id: uuid.UUID, data: PurchaseIn) -> Purchase:
        """Edit = replace supplier, bill details and all lines. Only while nothing is paid."""
        purchase = self._get_for_update(purchase_id)
        self._ensure_editable(purchase, "edited")
        supplier = self._resolve_supplier(data.supplier_id, current_id=purchase.supplier_id)
        bill_date = data.bill_date or purchase.bill_date
        self._check_dates(bill_date)
        if data.bill_number:
            self._ensure_bill_number_free(supplier, data.bill_number, exclude_id=purchase.id)
        kind, supplier_code = self._supply(supplier)
        built = self._build(data, kind)

        previous_total = purchase.total
        inventory = InventoryService(self.db, self.ctx)
        inventory.reverse_purchase(purchase)  # take out what the old lines brought in...
        purchase.supplier_id = supplier.id
        purchase.supplier = supplier
        purchase.bill_number = data.bill_number
        purchase.bill_date = bill_date
        purchase.due_date = data.due_date
        purchase.notes = data.notes
        purchase.supply_type = kind
        purchase.supplier_gstin = supplier.gstin
        purchase.supplier_state_code = supplier_code
        purchase.items = built.items
        purchase.subtotal = built.subtotal
        purchase.discount_total = built.discount_total
        purchase.tax_total = built.tax_total
        purchase.total = built.total
        self._flush_guarding_bill_number()
        inventory.apply_purchase(purchase)  # ...and bring in what the new lines say
        self._record(
            "purchase.updated",
            purchase,
            {
                "number": purchase.display_number,
                "total_from": str(previous_total),
                "total": str(purchase.total),
            },
        )
        self.db.commit()
        return purchase

    def cancel(self, purchase_id: uuid.UUID, reason: str) -> Purchase:
        purchase = self._get_for_update(purchase_id)
        if purchase.status == PurchaseStatus.CANCELLED:
            return purchase
        self._ensure_editable(purchase, "cancelled")
        InventoryService(self.db, self.ctx).reverse_purchase(purchase)
        purchase.status = PurchaseStatus.CANCELLED
        purchase.cancelled_at = datetime.now(UTC)
        purchase.cancel_reason = reason
        self._record("purchase.cancelled", purchase, {"number": purchase.display_number})
        self.db.commit()
        return purchase

    # ---- supplier payments --------------------------------------------------------------

    def pay(self, purchase_id: uuid.UUID, data: SupplierPaymentIn) -> Purchase:
        purchase = self._get_for_update(purchase_id)
        self._add_payment(
            purchase,
            amount=data.amount,
            payment_date=data.payment_date or business_today(),
            method=data.method,
            reference=data.reference,
            notes=data.notes,
        )
        self.db.commit()
        return purchase

    def void_payment(self, payment_id: uuid.UUID, reason: str) -> Purchase:
        payment = self.purchases.get_payment(payment_id)  # None for other businesses' payments
        if payment is None:
            raise NotFoundError("Payment not found", code="PAYMENT_NOT_FOUND")
        purchase = self._get_for_update(payment.purchase_id)
        if payment.voided_at is None:
            payment.voided_at = datetime.now(UTC)
            payment.void_reason = reason
            self.db.flush()
            purchase.amount_paid = self.purchases.active_paid(purchase.id)
            self._record(
                "purchase.payment_voided",
                purchase,
                {
                    "payment_id": str(payment.id),
                    "amount": str(payment.amount),
                    "number": purchase.display_number,
                },
            )
            self.db.commit()
        return purchase

    # ---- helpers ------------------------------------------------------------------------

    def _get_for_update(self, purchase_id: uuid.UUID) -> Purchase:
        purchase = self.purchases.get_for_update(purchase_id)
        if purchase is None:
            raise NotFoundError("Purchase bill not found", code="PURCHASE_NOT_FOUND")
        return purchase

    def _add_payment(
        self,
        purchase: Purchase,
        *,
        amount: Decimal,
        payment_date: date,
        method: PaymentMethod,
        reference: str | None = None,
        notes: str | None = None,
        field_prefix: str = "",
    ) -> SupplierPayment:
        if purchase.status == PurchaseStatus.CANCELLED:
            raise ConflictError("A cancelled bill can't take payments.", code="PURCHASE_CANCELLED")
        errors: list[tuple[str, str]] = []
        if amount > purchase.balance_due:
            errors.append(
                (
                    f"{field_prefix}amount",
                    f"More than the balance due (₹{purchase.balance_due:,.2f})"
                    if purchase.balance_due > 0
                    else "This bill is already fully paid",
                )
            )
        if payment_date < purchase.bill_date:
            errors.append((f"{field_prefix}payment_date", "Can't be before the bill date"))
        if payment_date > business_today():
            errors.append((f"{field_prefix}payment_date", "Can't be in the future"))
        if errors:
            raise FieldValidationError(errors)

        payment = SupplierPayment(
            organization_id=self.ctx.organization.id,
            supplier_id=purchase.supplier_id,
            payment_date=payment_date,
            amount=amount,
            method=method,
            reference=reference,
            notes=notes,
            created_by_id=self.ctx.user.id,
        )
        purchase.payments.append(payment)
        self.db.flush()
        purchase.amount_paid = self.purchases.active_paid(purchase.id)
        self._record(
            "purchase.payment_recorded",
            purchase,
            {
                "payment_id": str(payment.id),
                "amount": str(amount),
                "method": METHOD_LABEL[method],
                "number": purchase.display_number,
            },
        )
        return payment

    def _ensure_editable(self, purchase: Purchase, verb: str) -> None:
        if purchase.status == PurchaseStatus.CANCELLED:
            raise ConflictError(f"A cancelled bill can't be {verb}.", code="PURCHASE_CANCELLED")
        if purchase.amount_paid > 0:
            raise ConflictError(
                f"This bill has payments recorded, so it can't be {verb}. Void the payments first.",
                code="PURCHASE_HAS_PAYMENTS",
            )

    def _resolve_supplier(
        self, supplier_id: uuid.UUID, *, current_id: uuid.UUID | None = None
    ) -> Supplier:
        supplier = self.suppliers.get(supplier_id)  # None for other businesses' ids
        if supplier is None:
            raise FieldValidationError([("supplier_id", "Supplier not found")])
        if supplier.is_archived and supplier.id != current_id:
            raise FieldValidationError(
                [("supplier_id", "This supplier is archived. Restore them first.")]
            )
        return supplier

    @staticmethod
    def _check_dates(bill_date: date) -> None:
        if bill_date > business_today():
            raise FieldValidationError([("bill_date", "Can't be in the future")])

    def _ensure_bill_number_free(
        self, supplier: Supplier, bill_number: str, *, exclude_id: uuid.UUID | None = None
    ) -> None:
        existing = self.purchases.find_completed_by_bill_number(
            supplier.id, bill_number, exclude_id=exclude_id
        )
        if existing is not None:
            raise ConflictError(
                f"Bill {bill_number} from {supplier.name} is already recorded "
                f"as {existing.display_number}.",
                code="PURCHASE_BILL_EXISTS",
                details={"field": "bill_number", "purchase_id": str(existing.id)},
            )

    def _flush_guarding_bill_number(self) -> None:
        """A concurrent request may have saved the same supplier bill first; the unique index
        rejects ours, reported as a clean 409."""
        try:
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise ConflictError(
                "This supplier bill is already recorded.",
                code="PURCHASE_BILL_EXISTS",
                details={"field": "bill_number"},
            ) from None

    def _supply(self, supplier: Supplier) -> tuple[SupplyType, str | None]:
        """Inter-state (IGST) when the supplier's state (from their GSTIN, else their address)
        and the business's state are both known and differ; otherwise CGST + SGST."""
        org = self.ctx.organization
        supplier_code = business_state_code(gstin=supplier.gstin, state=supplier.state)
        own_code = business_state_code(gstin=org.gstin, state=org.state)
        return supply_type(seller_code=own_code, place_of_supply=supplier_code), supplier_code

    def _build(self, data: PurchaseIn, kind: SupplyType) -> BuiltPurchase:
        products = self.products.get_many(i.product_id for i in data.items if i.product_id)
        errors: list[tuple[str, str]] = []
        items: list[PurchaseItem] = []
        subtotal = discount_total = tax_total = total = ZERO

        for index, line in enumerate(data.items):
            field = f"items.{index}"
            product = products.get(line.product_id) if line.product_id else None
            if line.product_id and product is None:
                errors.append((f"{field}.product_id", "Product not found"))
                continue
            tax_rate = (
                line.tax_rate
                if line.tax_rate is not None
                else (product.tax_rate if product else Decimal("0"))
            )
            try:
                amounts = calculate_line(
                    quantity=line.quantity,
                    unit_price=line.unit_cost,
                    discount=line.discount,
                    tax_rate=tax_rate,
                )
            except ValueError as exc:
                errors.append((f"{field}.discount", str(exc)))
                continue
            split = split_tax(amounts.tax, kind)
            items.append(
                PurchaseItem(
                    organization_id=self.ctx.organization.id,
                    product_id=product.id if product else None,
                    position=index,
                    description=line.description or (product.name if product else ""),
                    unit=line.unit or (product.unit if product else None),
                    hsn_code=line.hsn_code or (product.hsn_code if product else None),
                    quantity=line.quantity,
                    unit_cost=line.unit_cost,
                    discount=amounts.discount,
                    tax_rate=tax_rate,
                    taxable_amount=amounts.taxable,
                    tax_amount=amounts.tax,
                    cgst_amount=split.cgst,
                    sgst_amount=split.sgst,
                    igst_amount=split.igst,
                    total=amounts.total,
                )
            )
            subtotal += amounts.gross
            discount_total += amounts.discount
            tax_total += amounts.tax
            total += amounts.total

        if errors:
            raise FieldValidationError(errors)
        if total > MAX_TOTAL:
            raise FieldValidationError([("items", "The bill total is too large")])
        return BuiltPurchase(items, subtotal, discount_total, tax_total, total)

    def _record(
        self, action: str, purchase: Purchase, details: dict[str, object] | None = None
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type=ENTITY,
            entity_id=purchase.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
