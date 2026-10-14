"""Product & service catalog, scoped to the caller's organization."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import (
    ConflictError,
    FieldValidationError,
    NotFoundError,
    PermissionDeniedError,
)
from app.core.permissions import Permission
from app.models.product import Product, ProductKind
from app.repositories.product_repository import ProductRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.product import (
    ProductCreate,
    ProductListParams,
    ProductOut,
    ProductUpdate,
    product_view,
)
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.inventory_service import InventoryService

ENTITY = "product"
# Columns that can't be null: a null/blank value in a PATCH means "unchanged".
_REQUIRED = {"name", "kind", "unit", "price", "tax_rate", "track_stock"}


class ProductService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.products = ProductRepository(db, ctx.organization.id)

    def search(self, params: ProductListParams) -> PaginatedResponse[ProductOut]:
        items, total = self.products.search(params)
        return PaginatedResponse(
            data=[self.view(p) for p in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def view(self, product: Product) -> ProductOut:
        return product_view(product, show_cost=self.ctx.can(Permission.PURCHASES_VIEW))

    def get(self, product_id: uuid.UUID) -> Product:
        product = self.products.get(product_id)
        if product is None:
            raise NotFoundError("Product not found", code="PRODUCT_NOT_FOUND")
        return product

    def create(
        self,
        data: ProductCreate,
        *,
        commit: bool = True,
        activity_details: dict[str, object] | None = None,
    ) -> Product:
        """`commit=False` lets a caller (the spreadsheet import) create many products in one
        all-or-nothing transaction with the same checks."""
        if data.cost_price is not None:
            self._ensure_can_set_cost()
        if data.sku:
            self._ensure_sku_free(data.sku)
        with self._sku_race_guard():
            product = self.products.add(
                **data.model_dump(exclude={"opening_stock"}), created_by_id=self.ctx.user.id
            )
        if product.track_stock:
            InventoryService(self.db, self.ctx).record_opening_stock(product, data.opening_stock)
        self._record("product.created", product, activity_details)
        if commit:
            self.db.commit()
        return product

    def update(self, product_id: uuid.UUID, data: ProductUpdate) -> Product:
        product = self.get(product_id)
        changes = {
            key: value
            for key, value in data.model_dump(exclude_unset=True).items()
            if not (key in _REQUIRED and value is None) and getattr(product, key) != value
        }
        if not changes:
            return product
        if "cost_price" in changes:
            self._ensure_can_set_cost()
        kind = changes.get("kind", product.kind)
        if kind == ProductKind.SERVICE and changes.get("track_stock", product.track_stock):
            raise FieldValidationError([("track_stock", "Services don't have stock")])
        if changes.get("sku") and not product.is_archived:
            self._ensure_sku_free(changes["sku"], exclude_id=product.id)
        with self._sku_race_guard():
            for key, value in changes.items():
                setattr(product, key, value)
        self._record("product.updated", product, {"fields": sorted(changes)})
        self.db.commit()
        return product

    def archive(self, product_id: uuid.UUID) -> Product:
        product = self.get(product_id)
        if not product.is_archived:
            product.archived_at = datetime.now(UTC)
            self._record("product.archived", product)
            self.db.commit()
        return product

    def restore(self, product_id: uuid.UUID) -> Product:
        product = self.get(product_id)
        if product.is_archived:
            if product.sku:
                self._ensure_sku_free(product.sku, exclude_id=product.id)
            with self._sku_race_guard():
                product.archived_at = None
            self._record("product.restored", product)
            self.db.commit()
        return product

    def _ensure_can_set_cost(self) -> None:
        if not self.ctx.can(Permission.PURCHASES_MANAGE):
            raise PermissionDeniedError("Only an owner can set a cost price.")

    def _ensure_sku_free(self, sku: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = self.products.find_active_by_sku(sku, exclude_id=exclude_id)
        if existing is not None:
            raise ConflictError(
                f"{existing.name} already uses this SKU.",
                code="PRODUCT_SKU_EXISTS",
                details={"field": "sku", "product_id": str(existing.id)},
            )

    @contextmanager
    def _sku_race_guard(self) -> Iterator[None]:
        try:
            yield
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise ConflictError(
                "Another product already uses this SKU.",
                code="PRODUCT_SKU_EXISTS",
                details={"field": "sku"},
            ) from None

    def _record(
        self, action: str, product: Product, details: dict[str, object] | None = None
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type=ENTITY,
            entity_id=product.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
