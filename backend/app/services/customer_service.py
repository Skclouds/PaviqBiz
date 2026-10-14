"""Customer management. Every operation is scoped to the caller's verified organization."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError
from app.models.customer import Customer
from app.repositories.activity_log_repository import ActivityLogRepository
from app.repositories.customer_repository import CustomerRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.customer import (
    CustomerCreate,
    CustomerFacets,
    CustomerListParams,
    CustomerOut,
    CustomerUpdate,
)
from app.schemas.organization import ActivityOut
from app.services.activity_service import activity_views, record_activity
from app.services.context import TenantContext

ENTITY = "customer"


class CustomerService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.customers = CustomerRepository(db, ctx.organization.id)

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: CustomerListParams) -> PaginatedResponse[CustomerOut]:
        items, total = self.customers.search(params)
        return PaginatedResponse(
            data=[CustomerOut.model_validate(c) for c in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def facets(self) -> CustomerFacets:
        active, archived = self.customers.counts()
        return CustomerFacets(
            cities=self.customers.cities(), total_active=active, total_archived=archived
        )

    def get(self, customer_id: uuid.UUID) -> Customer:
        customer = self.customers.get(customer_id)
        if customer is None:
            raise NotFoundError("Customer not found", code="CUSTOMER_NOT_FOUND")
        return customer

    def activity(self, customer_id: uuid.UUID) -> list[ActivityOut]:
        self.get(customer_id)  # 404 for unknown / other-tenant ids
        rows = ActivityLogRepository(self.db).list_for_entity(
            self.ctx.organization.id, ENTITY, customer_id
        )
        return activity_views(rows)

    # ---- commands -----------------------------------------------------------------------

    def create(
        self,
        data: CustomerCreate,
        *,
        commit: bool = True,
        activity_details: dict[str, object] | None = None,
    ) -> Customer:
        """`commit=False` lets a caller (the spreadsheet import) create many customers in one
        all-or-nothing transaction with the same checks."""
        if data.phone:
            self._ensure_phone_free(data.phone)
        with self._phone_race_guard(data.phone):
            customer = self.customers.add(**data.model_dump(), created_by_id=self.ctx.user.id)
        self._record("customer.created", customer, activity_details)
        if commit:
            self.db.commit()
        return customer

    def update(self, customer_id: uuid.UUID, data: CustomerUpdate) -> Customer:
        customer = self.get(customer_id)
        changes = {
            key: value
            for key, value in data.model_dump(exclude_unset=True).items()
            if getattr(customer, key) != value
        }
        if not changes:
            return customer
        if changes.get("phone") and not customer.is_archived:
            self._ensure_phone_free(changes["phone"], exclude_id=customer.id)

        with self._phone_race_guard(changes.get("phone")):
            for key, value in changes.items():
                setattr(customer, key, value)
        # Field names only: values may be personal data.
        self._record("customer.updated", customer, {"fields": sorted(changes)})
        self.db.commit()
        return customer

    def archive(self, customer_id: uuid.UUID) -> Customer:
        customer = self.get(customer_id)
        if customer.is_archived:
            return customer
        customer.archived_at = datetime.now(UTC)
        self._record("customer.archived", customer)
        self.db.commit()
        return customer

    def restore(self, customer_id: uuid.UUID) -> Customer:
        customer = self.get(customer_id)
        if not customer.is_archived:
            return customer
        if customer.phone:
            self._ensure_phone_free(customer.phone, exclude_id=customer.id)
        with self._phone_race_guard(customer.phone):
            customer.archived_at = None
        self._record("customer.restored", customer)
        self.db.commit()
        return customer

    # ---- helpers ------------------------------------------------------------------------

    def _ensure_phone_free(self, phone: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = self.customers.find_active_by_phone(phone, exclude_id=exclude_id)
        if existing is not None:
            raise self._phone_conflict(existing.id, existing.name)

    def _phone_conflict(self, customer_id: uuid.UUID | None, name: str | None) -> ConflictError:
        return ConflictError(
            f"{name} already uses this phone number." if name else "This phone number is in use.",
            code="CUSTOMER_PHONE_EXISTS",
            details={"field": "phone", "customer_id": str(customer_id) if customer_id else None},
        )

    @contextmanager
    def _phone_race_guard(self, phone: str | None) -> Iterator[None]:
        """Flushes the writes made inside the block. If a concurrent request took the same phone
        number first, the unique index rejects the flush; report it as a clean 409."""
        try:
            yield
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            existing = self.customers.find_active_by_phone(phone) if phone else None
            raise self._phone_conflict(
                existing.id if existing else None, existing.name if existing else None
            ) from None

    def _record(
        self, action: str, customer: Customer, details: dict[str, object] | None = None
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type=ENTITY,
            entity_id=customer.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
