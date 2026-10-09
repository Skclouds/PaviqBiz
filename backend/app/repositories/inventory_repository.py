import uuid
from decimal import Decimal

from sqlalchemy import func, select

from app.models.inventory import InventoryTransaction
from app.models.purchase import Purchase, PurchaseItem, PurchaseStatus
from app.repositories.base import TenantRepository


class InventoryRepository(TenantRepository[InventoryTransaction]):
    model = InventoryTransaction

    def ledger(
        self, product_id: uuid.UUID, *, page: int, page_size: int
    ) -> tuple[list[InventoryTransaction], int]:
        stmt = (
            self.scoped()
            .where(InventoryTransaction.product_id == product_id)
            .order_by(InventoryTransaction.created_at.desc(), InventoryTransaction.id)
        )
        return self.paginate(stmt, page=page, page_size=page_size)

    def net_by_product_for_sale(self, sale_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
        """What a sale currently contributes to each product's stock (negative = taken out)."""
        rows = self.db.execute(
            select(InventoryTransaction.product_id, func.sum(InventoryTransaction.quantity))
            .where(
                InventoryTransaction.organization_id == self.organization_id,
                InventoryTransaction.sale_id == sale_id,
            )
            .group_by(InventoryTransaction.product_id)
        ).all()
        return {product_id: Decimal(total) for product_id, total in rows if total}

    def net_by_product_for_purchase(self, purchase_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
        """What a purchase bill currently contributes to each product's stock (+ = brought in)."""
        rows = self.db.execute(
            select(InventoryTransaction.product_id, func.sum(InventoryTransaction.quantity))
            .where(
                InventoryTransaction.organization_id == self.organization_id,
                InventoryTransaction.purchase_id == purchase_id,
            )
            .group_by(InventoryTransaction.product_id)
        ).all()
        return {product_id: Decimal(total) for product_id, total in rows if total}

    def latest_unit_cost(
        self, product_id: uuid.UUID, *, exclude_purchase_id: uuid.UUID, include_gst: bool
    ) -> Decimal | None:
        """Unit cost on the most recent other completed bill line for this product."""
        value = (
            PurchaseItem.taxable_amount + PurchaseItem.tax_amount
            if include_gst
            else PurchaseItem.taxable_amount
        )
        row = self.db.execute(
            select(value, PurchaseItem.quantity)
            .join(Purchase, Purchase.id == PurchaseItem.purchase_id)
            .where(
                PurchaseItem.organization_id == self.organization_id,
                PurchaseItem.product_id == product_id,
                Purchase.status == PurchaseStatus.COMPLETED,
                Purchase.id != exclude_purchase_id,
            )
            .order_by(Purchase.bill_date.desc(), Purchase.created_at.desc())
            .limit(1)
        ).first()
        if row is None or not row[1]:
            return None
        return Decimal(row[0]) / Decimal(row[1])
