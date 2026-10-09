import uuid
from collections.abc import Iterable

from sqlalchemy import ColumnElement, func, or_, select

from app.models.product import Product
from app.repositories.base import TenantRepository, escape_like
from app.schemas.inventory import InventoryListParams
from app.schemas.product import ProductListParams

_SORTS = {
    "name": (func.lower(Product.name).asc(), Product.id),
    "-name": (func.lower(Product.name).desc(), Product.id),
    "-created_at": (Product.created_at.desc(), Product.id),
    "price": (Product.price.asc(), Product.id),
    "-price": (Product.price.desc(), Product.id),
}


class ProductRepository(TenantRepository[Product]):
    model = Product

    def search(self, params: ProductListParams) -> tuple[list[Product], int]:
        stmt = self.scoped()
        if params.status == "active":
            stmt = stmt.where(Product.archived_at.is_(None))
        elif params.status == "archived":
            stmt = stmt.where(Product.archived_at.is_not(None))
        if params.kind:
            stmt = stmt.where(Product.kind == params.kind)
        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            conditions: list[ColumnElement[bool]] = [
                Product.name.ilike(pattern, escape="\\"),
                Product.sku.ilike(pattern, escape="\\"),
            ]
            stmt = stmt.where(or_(*conditions))
        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def find_active_by_sku(
        self, sku: str, *, exclude_id: uuid.UUID | None = None
    ) -> Product | None:
        stmt = self.scoped().where(
            func.lower(Product.sku) == sku.lower(), Product.archived_at.is_(None)
        )
        if exclude_id is not None:
            stmt = stmt.where(Product.id != exclude_id)
        return self.db.scalar(stmt)

    def get_many(self, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Product]:
        """Products of THIS organization with the given ids (others are silently absent)."""
        wanted = set(ids)
        if not wanted:
            return {}
        return {p.id: p for p in self.db.scalars(self.scoped().where(Product.id.in_(wanted)))}

    # ---- inventory --------------------------------------------------------------------------

    def lock_many(self, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Product]:
        """SELECT ... FOR UPDATE, always in id order so concurrent sales can't deadlock."""
        wanted = sorted(set(ids))
        if not wanted:
            return {}
        stmt = self.scoped().where(Product.id.in_(wanted)).order_by(Product.id).with_for_update()
        return {p.id: p for p in self.db.scalars(stmt)}

    def inventory_search(self, params: InventoryListParams) -> tuple[list[Product], int]:
        stmt = self.scoped().where(Product.track_stock.is_(True), Product.archived_at.is_(None))
        if params.status == "low":
            stmt = stmt.where(
                Product.reorder_level.is_not(None), Product.stock_quantity <= Product.reorder_level
            )
        elif params.status == "out":
            stmt = stmt.where(Product.stock_quantity <= 0)
        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            stmt = stmt.where(
                or_(
                    Product.name.ilike(pattern, escape="\\"),
                    Product.sku.ilike(pattern, escape="\\"),
                )
            )
        order = {
            "name": (func.lower(Product.name).asc(), Product.id),
            "stock": (Product.stock_quantity.asc(), func.lower(Product.name)),
            "-stock": (Product.stock_quantity.desc(), func.lower(Product.name)),
        }[params.sort]
        return self.paginate(stmt.order_by(*order), page=params.page, page_size=params.page_size)

    def inventory_counts(self) -> tuple[int, int, int]:
        """(tracked, low stock, out of stock) among active products."""
        low = Product.reorder_level.is_not(None) & (Product.stock_quantity <= Product.reorder_level)
        row = self.db.execute(
            select(
                func.count(),
                func.count().filter(low),
                func.count().filter(Product.stock_quantity <= 0),
            ).where(
                Product.organization_id == self.organization_id,
                Product.track_stock.is_(True),
                Product.archived_at.is_(None),
            )
        ).one()
        return int(row[0]), int(row[1]), int(row[2])
