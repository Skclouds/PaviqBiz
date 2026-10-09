"""Suppliers (Phase 14). Every operation is scoped to the caller's verified organization."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError
from app.models.supplier import Supplier
from app.repositories.activity_log_repository import ActivityLogRepository
from app.repositories.purchase_repository import PurchaseRepository
from app.repositories.supplier_repository import SupplierRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.organization import ActivityOut
from app.schemas.purchase import SupplierPaymentOut
from app.schemas.supplier import (
    SupplierCreate,
    SupplierListParams,
    SupplierOut,
    SupplierTotals,
    SupplierUpdate,
)
from app.services.activity_service import activity_views, record_activity
from app.services.context import TenantContext

ENTITY = "supplier"


class SupplierService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.suppliers = SupplierRepository(db, ctx.organization.id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: SupplierListParams) -> PaginatedResponse[SupplierOut]:
        items, total = self.suppliers.search(params)
        balances = self.suppliers.balances(s.id for s in items)
        return PaginatedResponse(
            data=[self._view(s, balances.get(s.id)) for s in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def get(self, supplier_id: uuid.UUID) -> Supplier:
        supplier = self.suppliers.get(supplier_id)
        if supplier is None:
            raise NotFoundError("Supplier not found", code="SUPPLIER_NOT_FOUND")
        return supplier

    def view(self, supplier: Supplier) -> SupplierOut:
        return self._view(supplier, self.suppliers.balances([supplier.id]).get(supplier.id))

    def totals(self, supplier_id: uuid.UUID) -> SupplierTotals:
        self.get(supplier_id)
        bills, purchased, paid, owed, overdue = self.suppliers.totals(supplier_id)
        return SupplierTotals(
            bills=bills, purchased=purchased, paid=paid, balance_due=owed, overdue=overdue
        )

    def payments(
        self, supplier_id: uuid.UUID, *, page: int, page_size: int
    ) -> PaginatedResponse[SupplierPaymentOut]:
        self.get(supplier_id)
        items, total = PurchaseRepository(self.db, self.ctx.organization.id).supplier_payments(
            supplier_id, page=page, page_size=page_size
        )
        return PaginatedResponse(
            data=[SupplierPaymentOut.model_validate(p) for p in items],
            pagination=PaginationMeta.build(page=page, page_size=page_size, total=total),
        )

    def activity(self, supplier_id: uuid.UUID) -> list[ActivityOut]:
        self.get(supplier_id)
        rows = ActivityLogRepository(self.db).list_for_entity(
            self.ctx.organization.id, ENTITY, supplier_id
        )
        return activity_views(rows)

    # ---- commands -----------------------------------------------------------------------

    def create(self, data: SupplierCreate) -> Supplier:
        if data.gstin:
            self._ensure_gstin_free(data.gstin)
        with self._gstin_race_guard():
            supplier = self.suppliers.add(**data.model_dump(), created_by_id=self.ctx.user.id)
        self._record("supplier.created", supplier, {"name": supplier.name})
        self.db.commit()
        return supplier

    def update(self, supplier_id: uuid.UUID, data: SupplierUpdate) -> Supplier:
        supplier = self.get(supplier_id)
        changes = {
            key: value
            for key, value in data.model_dump(exclude_unset=True).items()
            if getattr(supplier, key) != value
        }
        if not changes:
            return supplier
        if changes.get("gstin") and not supplier.is_archived:
            self._ensure_gstin_free(changes["gstin"], exclude_id=supplier.id)
        with self._gstin_race_guard():
            for key, value in changes.items():
                setattr(supplier, key, value)
        self._record("supplier.updated", supplier, {"fields": sorted(changes)})
        self.db.commit()
        return supplier

    def archive(self, supplier_id: uuid.UUID) -> Supplier:
        supplier = self.get(supplier_id)
        if not supplier.is_archived:
            supplier.archived_at = datetime.now(UTC)
            self._record("supplier.archived", supplier)
            self.db.commit()
        return supplier

    def restore(self, supplier_id: uuid.UUID) -> Supplier:
        supplier = self.get(supplier_id)
        if supplier.is_archived:
            if supplier.gstin:
                self._ensure_gstin_free(supplier.gstin, exclude_id=supplier.id)
            with self._gstin_race_guard():
                supplier.archived_at = None
            self._record("supplier.restored", supplier)
            self.db.commit()
        return supplier

    # ---- helpers ------------------------------------------------------------------------

    @staticmethod
    def _view(supplier: Supplier, balance: object) -> SupplierOut:
        out = SupplierOut.model_validate(supplier)
        return out.model_copy(update={"balance_due": balance or 0}) if balance else out

    def _ensure_gstin_free(self, gstin: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = self.suppliers.find_active_by_gstin(gstin, exclude_id=exclude_id)
        if existing is not None:
            raise ConflictError(
                f"{existing.name} already has this GSTIN.",
                code="SUPPLIER_GSTIN_EXISTS",
                details={"field": "gstin", "supplier_id": str(existing.id)},
            )

    @contextmanager
    def _gstin_race_guard(self) -> Iterator[None]:
        try:
            yield
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise ConflictError(
                "Another supplier already has this GSTIN.",
                code="SUPPLIER_GSTIN_EXISTS",
                details={"field": "gstin"},
            ) from None

    def _record(
        self, action: str, supplier: Supplier, details: dict[str, object] | None = None
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type=ENTITY,
            entity_id=supplier.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
