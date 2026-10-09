"""Stock levels and the stock ledger.

Every change to a product's stock goes through `_move`, which (with the product row locked)
writes an InventoryTransaction and updates Product.stock_quantity in the same transaction,
so stock_quantity always equals the sum of the product's ledger entries.

Purchase bills (Phase 14) also maintain each product's cost price here: a weighted average over
the stock on hand for stock-tracked products, the latest bill's unit cost otherwise.
"""

import uuid
from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError, PermissionDeniedError
from app.core.permissions import Permission, Role
from app.models.inventory import InventoryTransaction, StockMovement
from app.models.notification import NotificationKind
from app.models.organization import Organization, OrganizationMember
from app.models.product import Product
from app.models.sale import Sale
from app.repositories.inventory_repository import InventoryRepository
from app.repositories.product_repository import ProductRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.inventory import (
    InventoryListParams,
    InventorySummary,
    InventoryTransactionOut,
    StockAdjustIn,
)
from app.schemas.product import ProductOut, product_view
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.notification_service import notify
from app.utils.money import format_quantity

if TYPE_CHECKING:
    from app.models.purchase import Purchase, PurchaseItem

COST_PLACES = Decimal("0.0001")


def cost_includes_gst(organization: Organization) -> bool:
    """A GST-registered business claims the GST on its purchases back as input credit, so its
    cost is the price before GST. Without a GSTIN it can't, and the GST is part of the cost."""
    return not organization.gstin


def line_cost_value(item: "PurchaseItem", *, include_gst: bool) -> Decimal:
    """What a purchase line adds to the cost of the goods (after its discount)."""
    return item.taxable_amount + (item.tax_amount if include_gst else Decimal("0"))


def _round_cost(value: Decimal) -> Decimal:
    return value.quantize(COST_PLACES, rounding=ROUND_HALF_UP)


class InventoryService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.products = ProductRepository(db, ctx.organization.id)
        self.ledger = InventoryRepository(db, ctx.organization.id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: InventoryListParams) -> PaginatedResponse[ProductOut]:
        items, total = self.products.inventory_search(params)
        return PaginatedResponse(
            data=[self.view(p) for p in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def view(self, product: Product) -> ProductOut:
        return product_view(product, show_cost=self.ctx.can(Permission.PURCHASES_VIEW))

    def summary(self) -> InventorySummary:
        tracked, low, out = self.products.inventory_counts()
        return InventorySummary(tracked=tracked, low_stock=low, out_of_stock=out)

    def transactions(
        self, product_id: uuid.UUID, *, page: int, page_size: int
    ) -> PaginatedResponse[InventoryTransactionOut]:
        self._get_product(product_id)  # 404 for unknown / other businesses' products
        items, total = self.ledger.ledger(product_id, page=page, page_size=page_size)
        return PaginatedResponse(
            data=[self.transaction_view(t) for t in items],
            pagination=PaginationMeta.build(page=page, page_size=page_size, total=total),
        )

    @staticmethod
    def transaction_view(tx: InventoryTransaction) -> InventoryTransactionOut:
        return InventoryTransactionOut.model_validate(tx).model_copy(
            update={"created_by_name": tx.created_by.full_name if tx.created_by else None}
        )

    # ---- manual changes -----------------------------------------------------------------

    def adjust(
        self, product_id: uuid.UUID, data: StockAdjustIn
    ) -> tuple[Product, InventoryTransaction | None]:
        # Receiving stock is everyday work; removing stock or overwriting a count is not.
        needed = Permission.INVENTORY_RECEIVE if data.mode == "add" else Permission.INVENTORY_ADJUST
        if not self.ctx.can(needed):
            raise PermissionDeniedError("Only an owner can remove stock or set a stock count.")

        self._get_product(product_id)
        product = self.products.lock_many([product_id])[product_id]
        if not product.track_stock:
            raise ConflictError(
                "Turn on stock tracking for this product first.", code="STOCK_NOT_TRACKED"
            )

        if data.mode == "add":
            delta, movement = data.quantity, StockMovement.RECEIVED
        elif data.mode == "remove":
            delta, movement = -data.quantity, StockMovement.ADJUSTMENT
        else:  # set to a physical count
            delta, movement = data.quantity - product.stock_quantity, StockMovement.ADJUSTMENT
        if delta == 0:
            return product, None

        default_reason = {"add": "Stock received", "remove": "Stock removed", "set": "Stock count"}
        tx = self._move(product, delta, movement, reason=data.reason or default_reason[data.mode])
        record_activity(
            self.db,
            "inventory.adjusted",
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="product",
            entity_id=product.id,
            details={"mode": data.mode, "change": format_quantity(delta), "name": product.name},
            ip_address=self.ctx.client.ip_address,
        )
        self.db.commit()
        return product, tx

    def record_opening_stock(self, product: Product, quantity: Decimal) -> None:
        """For a product created with track_stock and opening stock (caller commits)."""
        if quantity > 0:
            self._move(product, quantity, StockMovement.OPENING, reason="Opening stock")

    # ---- sales (called by SaleService inside its transaction) ---------------------------

    def apply_sale(self, sale: Sale) -> None:
        """Takes each tracked product's sold quantity out of stock."""
        sold: dict[uuid.UUID, Decimal] = {}
        for item in sale.items:
            if item.product_id:
                sold[item.product_id] = sold.get(item.product_id, Decimal("0")) + item.quantity
        products = self.products.lock_many(sold)
        for product_id, quantity in sold.items():
            product = products.get(product_id)
            if product and product.track_stock:
                self._move(
                    product,
                    -quantity,
                    StockMovement.SALE,
                    reason=sale.display_number,
                    sale_id=sale.id,
                )

    def reverse_sale(self, sale: Sale) -> None:
        """Undoes exactly what this sale did to stock so far (read from the ledger, so it is
        right even if a product's tracking was switched off in between)."""
        net = self.ledger.net_by_product_for_sale(sale.id)
        products = self.products.lock_many(net)
        for product_id, quantity in net.items():
            product = products.get(product_id)
            if product:
                self._move(
                    product,
                    -quantity,
                    StockMovement.SALE_REVERSAL,
                    reason=sale.display_number,
                    sale_id=sale.id,
                )

    # ---- purchases (called by PurchaseService inside its transaction) -------------------

    def _bill_lines(self, purchase: "Purchase") -> dict[uuid.UUID, tuple[Decimal, Decimal]]:
        """(quantity, cost value) per product on a bill."""
        include_gst = cost_includes_gst(self.ctx.organization)
        lines: dict[uuid.UUID, tuple[Decimal, Decimal]] = {}
        for item in purchase.items:
            if item.product_id:
                qty, value = lines.get(item.product_id, (Decimal("0"), Decimal("0")))
                lines[item.product_id] = (
                    qty + item.quantity,
                    value + line_cost_value(item, include_gst=include_gst),
                )
        return lines

    def apply_purchase(self, purchase: "Purchase") -> None:
        """Brings each tracked product's quantity into stock and updates every product's cost.

        Tracked: new cost = (stock on hand x old cost + this bill's cost) / (stock on hand +
        quantity received), with stock below zero counted as none. Not tracked: the bill's unit
        cost. Bills are averaged in the order they are entered, whatever their bill date."""
        received = self._bill_lines(purchase)
        products = self.products.lock_many(received)
        for product_id, (quantity, value) in received.items():
            product = products.get(product_id)
            if product is None:
                continue
            if not product.track_stock:
                product.cost_price = _round_cost(value / quantity)
                continue
            on_hand = max(product.stock_quantity, Decimal("0"))
            if product.cost_price is None or on_hand == 0:
                product.cost_price = _round_cost(value / quantity)
            else:
                product.cost_price = _round_cost(
                    (on_hand * product.cost_price + value) / (on_hand + quantity)
                )
            self._move(
                product,
                quantity,
                StockMovement.PURCHASE,
                reason=purchase.display_number,
                purchase_id=purchase.id,
            )

    def reverse_purchase(self, purchase: "Purchase") -> None:
        """Takes back exactly the stock this bill brought in (read from the ledger) and undoes
        its effect on cost where that can be done.

        Tracked products: the bill's cost is taken back out of the average while stock remains
        after the reversal; if the goods have already been sold (nothing would remain), the
        current cost is kept, since there's no stock left to re-value. Not tracked: the cost
        goes back to the latest other bill's unit cost, if there is one."""
        include_gst = cost_includes_gst(self.ctx.organization)
        net = self.ledger.net_by_product_for_purchase(purchase.id)
        lines = self._bill_lines(purchase)
        products = self.products.lock_many(set(net) | set(lines))
        for product_id, product in products.items():
            taken_in = net.get(product_id, Decimal("0"))
            if taken_in:
                line_qty, line_value = lines.get(product_id, (Decimal("0"), Decimal("0")))
                remaining = product.stock_quantity - taken_in
                if product.cost_price is not None and line_qty > 0 and remaining > 0:
                    unit = line_value / line_qty
                    revalued = (
                        product.stock_quantity * product.cost_price - taken_in * unit
                    ) / remaining
                    if revalued >= 0:
                        product.cost_price = _round_cost(revalued)
                self._move(
                    product,
                    -taken_in,
                    StockMovement.PURCHASE_REVERSAL,
                    reason=purchase.display_number,
                    purchase_id=purchase.id,
                )
            elif not product.track_stock and product_id in lines:
                latest = self.ledger.latest_unit_cost(
                    product_id, exclude_purchase_id=purchase.id, include_gst=include_gst
                )
                if latest is not None:
                    product.cost_price = _round_cost(latest)

    # ---- helpers ------------------------------------------------------------------------

    def _get_product(self, product_id: uuid.UUID) -> Product:
        product = self.products.get(product_id)
        if product is None:
            raise NotFoundError("Product not found", code="PRODUCT_NOT_FOUND")
        return product

    def _move(
        self,
        product: Product,
        delta: Decimal,
        movement: StockMovement,
        *,
        reason: str | None,
        sale_id: uuid.UUID | None = None,
        purchase_id: uuid.UUID | None = None,
    ) -> InventoryTransaction:
        """The only place stock changes. The caller must hold the product's row lock."""
        was_low = product.is_low_stock
        product.stock_quantity += delta
        tx = self.ledger.add(
            product_id=product.id,
            movement=movement,
            quantity=delta,
            balance_after=product.stock_quantity,
            reason=reason,
            sale_id=sale_id,
            purchase_id=purchase_id,
            created_by_id=self.ctx.user.id,
        )
        if product.is_low_stock and not was_low:
            self._alert_low_stock(product)
        return tx

    def _alert_low_stock(self, product: Product) -> None:
        """Notifies the owners once, when stock first drops to the reorder level."""
        owners = self.db.scalars(
            select(OrganizationMember.user_id).where(
                OrganizationMember.organization_id == self.ctx.organization.id,
                OrganizationMember.role == Role.OWNER,
            )
        )
        left = f"{format_quantity(product.stock_quantity)} {product.unit} left"
        for owner_id in owners:
            notify(
                self.db,
                organization_id=self.ctx.organization.id,
                user_id=owner_id,
                kind=NotificationKind.LOW_STOCK,
                title=f"Low stock: {product.name}",
                body=f"{left} (reorder at {format_quantity(product.reorder_level or Decimal(0))})",
                link="/inventory?status=low",
                entity_type="product",
                entity_id=product.id,
            )
