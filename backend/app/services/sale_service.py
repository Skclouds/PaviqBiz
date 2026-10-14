"""Sales: creation with line items and totals, replacement (edit), cancellation and queries."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.billing.entitlements import check_sales_limit
from app.core.exceptions import ConflictError, FieldValidationError, NotFoundError
from app.models.customer import Customer
from app.models.sale import Sale, SaleItem, SaleStatus
from app.repositories.activity_log_repository import ActivityLogRepository
from app.repositories.customer_repository import CustomerRepository
from app.repositories.product_repository import ProductRepository
from app.repositories.sale_repository import SaleRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.organization import ActivityOut
from app.schemas.sale import (
    SaleIn,
    SaleListParams,
    SalePreviewItemOut,
    SalePreviewOut,
    SalesSummaryParams,
    SalesTotals,
    SaleSummaryOut,
)
from app.services.activity_service import activity_views, record_activity
from app.services.context import TenantContext
from app.services.inventory_service import InventoryService
from app.services.payment_service import PaymentService
from app.utils.gst import (
    SupplyType,
    business_state_code,
    default_place_of_supply,
    split_tax,
    state_code,
    state_label,
    state_tax_name,
    supply_type,
)
from app.utils.money import ZERO, business_today, calculate_line

ENTITY = "sale"
MAX_TOTAL = Decimal("9999999999.99")  # NUMERIC(12, 2)


@dataclass(frozen=True)
class GstTreatment:
    place_of_supply: str | None
    supply_type: SupplyType
    seller: dict[str, str | None]
    buyer: dict[str, str | None] | None


@dataclass(frozen=True)
class BuiltSale:
    items: list[SaleItem]
    subtotal: Decimal
    discount_total: Decimal
    tax_total: Decimal
    total: Decimal


class SaleService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        org_id = ctx.organization.id
        self.sales = SaleRepository(db, org_id)
        self.products = ProductRepository(db, org_id)
        self.customers = CustomerRepository(db, org_id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: SaleListParams) -> PaginatedResponse[SaleSummaryOut]:
        items, total = self.sales.search(params)
        return PaginatedResponse(
            data=[SaleSummaryOut.model_validate(s) for s in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def totals(self, params: SalesSummaryParams) -> SalesTotals:
        row = self.sales.totals(params)
        return SalesTotals(
            count=row.sale_count,
            total_sales=row.total,
            total_tax=row.tax,
            amount_paid=row.paid,
            outstanding=row.outstanding,
            overdue=row.overdue,
            overdue_count=row.overdue_count,
        )

    def get(self, sale_id: uuid.UUID) -> Sale:
        sale = self.sales.get_with_payments(sale_id)
        if sale is None:
            raise NotFoundError("Sale not found", code="SALE_NOT_FOUND")
        return sale

    def activity(self, sale_id: uuid.UUID) -> list[ActivityOut]:
        self.get(sale_id)
        rows = ActivityLogRepository(self.db).list_for_entity(
            self.ctx.organization.id, ENTITY, sale_id
        )
        return activity_views(rows)

    # ---- commands -----------------------------------------------------------------------

    def create(self, data: SaleIn) -> Sale:
        customer = self._resolve_customer(data.customer_id)
        gst = self._gst_treatment(customer, data.place_of_supply)
        built = self._build(data, gst.supply_type)
        number = self.sales.next_number()  # also locks the business row (see check below)
        check_sales_limit(self.db, self.ctx.organization.id)  # plan limit (Phase 19)
        sale = self.sales.add(
            number=number,
            # Fixed at creation: a later change of prefix only affects new sales.
            invoice_number=f"{self.ctx.organization.invoice_prefix}{number:04d}",
            place_of_supply=gst.place_of_supply,
            supply_type=gst.supply_type,
            seller_snapshot=gst.seller,
            buyer_snapshot=gst.buyer,
            customer_id=customer.id if customer else None,
            sale_date=data.sale_date or business_today(),
            due_date=data.due_date,
            notes=data.notes,
            status=SaleStatus.COMPLETED,
            subtotal=built.subtotal,
            discount_total=built.discount_total,
            tax_total=built.tax_total,
            total=built.total,
            amount_paid=ZERO,
            items=built.items,
            created_by_id=self.ctx.user.id,
        )
        sale.customer = customer
        self._record(
            "sale.created", sale, {"number": sale.display_number, "total": str(sale.total)}
        )
        InventoryService(self.db, self.ctx).apply_sale(sale)
        if data.payment:
            # Paid at the counter: same transaction, so the sale is never saved without it.
            PaymentService(self.db, self.ctx).add(
                sale,
                amount=data.payment.amount or sale.total,
                payment_date=sale.sale_date,
                method=data.payment.method,
                reference=data.payment.reference,
                field_prefix="payment.",
            )
        self.db.commit()
        return sale

    def preview(self, data: SaleIn) -> SalePreviewOut:
        """The totals and GST split `create` would save, without saving anything."""
        customer = self._resolve_customer(data.customer_id)
        gst = self._gst_treatment(customer, data.place_of_supply)
        built = self._build(data, gst.supply_type)
        return SalePreviewOut(
            place_of_supply=gst.place_of_supply,
            place_of_supply_label=state_label(gst.place_of_supply),
            supply_type=gst.supply_type,
            state_tax_name=state_tax_name(gst.place_of_supply),
            items=[SalePreviewItemOut.model_validate(item) for item in built.items],
            subtotal=built.subtotal,
            discount_total=built.discount_total,
            tax_total=built.tax_total,
            cgst_total=sum((i.cgst_amount for i in built.items), ZERO),
            sgst_total=sum((i.sgst_amount for i in built.items), ZERO),
            igst_total=sum((i.igst_amount for i in built.items), ZERO),
            total=built.total,
        )

    def replace(self, sale_id: uuid.UUID, data: SaleIn) -> Sale:
        """Edit = replace customer, dates, notes and all lines. Only while nothing is paid."""
        sale = self.get(sale_id)
        self._ensure_editable(sale, "edited")
        customer = self._resolve_customer(data.customer_id, current=sale.customer)
        gst = self._gst_treatment(customer, data.place_of_supply)
        built = self._build(data, gst.supply_type)

        previous_total = sale.total
        # Editing re-issues the invoice: details are taken afresh (the number stays).
        sale.place_of_supply = gst.place_of_supply
        sale.supply_type = gst.supply_type
        sale.seller_snapshot = gst.seller
        sale.buyer_snapshot = gst.buyer
        sale.customer_id = customer.id if customer else None
        sale.customer = customer
        sale.sale_date = data.sale_date or sale.sale_date
        sale.due_date = data.due_date
        sale.notes = data.notes
        inventory = InventoryService(self.db, self.ctx)
        inventory.reverse_sale(sale)  # put back what the old lines took out...
        sale.items = built.items  # delete-orphan removes the old lines
        sale.subtotal = built.subtotal
        sale.discount_total = built.discount_total
        sale.tax_total = built.tax_total
        sale.total = built.total
        self.db.flush()
        inventory.apply_sale(sale)  # ...and take out what the new lines sell

        self._record(
            "sale.updated",
            sale,
            {
                "number": sale.display_number,
                "total_from": str(previous_total),
                "total": str(sale.total),
            },
        )
        self.db.commit()
        return sale

    def cancel(self, sale_id: uuid.UUID, reason: str) -> Sale:
        sale = self.get(sale_id)
        if sale.status == SaleStatus.CANCELLED:
            return sale
        self._ensure_editable(sale, "cancelled")
        InventoryService(self.db, self.ctx).reverse_sale(sale)
        sale.status = SaleStatus.CANCELLED
        sale.cancelled_at = datetime.now(UTC)
        sale.cancel_reason = reason
        self._record("sale.cancelled", sale, {"number": sale.display_number})
        self.db.commit()
        return sale

    # ---- helpers ------------------------------------------------------------------------

    def _ensure_editable(self, sale: Sale, verb: str) -> None:
        if sale.status == SaleStatus.CANCELLED:
            raise ConflictError(f"A cancelled sale can't be {verb}.", code="SALE_CANCELLED")
        if sale.amount_paid > 0:
            raise ConflictError(
                f"This sale has payments recorded, so it can't be {verb}. "
                "Remove the payments first.",
                code="SALE_HAS_PAYMENTS",
            )

    def _resolve_customer(
        self, customer_id: uuid.UUID | None, *, current: Customer | None = None
    ) -> Customer | None:
        if customer_id is None:
            return None
        customer = self.customers.get(customer_id)  # None for other businesses' ids
        if customer is None:
            raise FieldValidationError([("customer_id", "Customer not found")])
        # An archived customer can stay on a sale they're already on, but can't be newly chosen.
        if customer.is_archived and (current is None or current.id != customer.id):
            raise FieldValidationError(
                [("customer_id", "This customer is archived. Restore them first.")]
            )
        return customer

    def _gst_treatment(
        self, customer: Customer | None, requested_place: str | None
    ) -> GstTreatment:
        """Seller/buyer snapshots and the place of supply (requested, or worked out)."""
        org = self.ctx.organization
        seller_code = business_state_code(gstin=org.gstin, state=org.state)
        seller = {
            "name": org.name,
            "address": org.address,
            "city": org.city,
            "state": org.state,
            "state_code": seller_code,
            "gstin": org.gstin,
            "phone": org.phone,
            "email": org.email,
        }
        buyer = (
            {
                "name": customer.name,
                "address": customer.address,
                "city": customer.city,
                "state": customer.state,
                "state_code": state_code(customer.state),
                "gstin": customer.gstin,
                "phone": customer.phone,
                "email": customer.email,
            }
            if customer
            else None
        )
        place = requested_place or default_place_of_supply(
            seller_code=seller_code,
            buyer_gstin=customer.gstin if customer else None,
            buyer_state=customer.state if customer else None,
        )
        return GstTreatment(
            place_of_supply=place,
            supply_type=supply_type(seller_code=seller_code, place_of_supply=place),
            seller=seller,
            buyer=buyer,
        )

    def _build(self, data: SaleIn, kind: SupplyType) -> BuiltSale:
        products = self.products.get_many(i.product_id for i in data.items if i.product_id)
        errors: list[tuple[str, str]] = []
        items: list[SaleItem] = []
        subtotal = discount_total = tax_total = total = ZERO

        for index, line in enumerate(data.items):
            field = f"items.{index}"
            product = products.get(line.product_id) if line.product_id else None
            if line.product_id and product is None:
                errors.append((f"{field}.product_id", "Product not found"))
                continue

            # Explicit values on the line win; otherwise copy from the product (a snapshot).
            # (Ad-hoc lines always carry description and price; SaleItemIn enforces it.)
            unit_price = (
                line.unit_price
                if line.unit_price is not None
                else (product.price if product else ZERO)
            )
            description = line.description or (product.name if product else "")
            tax_rate = (
                line.tax_rate
                if line.tax_rate is not None
                else (product.tax_rate if product else Decimal("0"))
            )
            try:
                amounts = calculate_line(
                    quantity=line.quantity,
                    unit_price=unit_price,
                    discount=line.discount,
                    tax_rate=tax_rate,
                )
            except ValueError as exc:
                errors.append((f"{field}.discount", str(exc)))
                continue
            split = split_tax(amounts.tax, kind)

            items.append(
                SaleItem(
                    organization_id=self.ctx.organization.id,
                    product_id=product.id if product else None,
                    position=index,
                    description=description,
                    unit=line.unit or (product.unit if product else None),
                    quantity=line.quantity,
                    unit_price=unit_price,
                    discount=amounts.discount,
                    tax_rate=tax_rate,
                    taxable_amount=amounts.taxable,
                    tax_amount=amounts.tax,
                    cgst_amount=split.cgst,
                    sgst_amount=split.sgst,
                    igst_amount=split.igst,
                    total=amounts.total,
                    hsn_code=line.hsn_code or (product.hsn_code if product else None),
                    # Cost when sold, for gross profit (Phase 14); unknown for typed-in lines.
                    unit_cost=product.cost_price if product else None,
                )
            )
            subtotal += amounts.gross
            discount_total += amounts.discount
            tax_total += amounts.tax
            total += amounts.total

        if errors:
            raise FieldValidationError(errors)
        if total > MAX_TOTAL:
            raise FieldValidationError([("items", "The sale total is too large")])
        return BuiltSale(items, subtotal, discount_total, tax_total, total)

    def _record(self, action: str, sale: Sale, details: dict[str, object] | None = None) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type=ENTITY,
            entity_id=sale.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
