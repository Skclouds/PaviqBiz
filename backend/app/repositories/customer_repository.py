import uuid

from sqlalchemy import ColumnElement, func, or_, select

from app.models.customer import Customer
from app.repositories.base import TenantRepository, escape_like
from app.schemas.customer import CustomerListParams
from app.utils.phone import phone_search_digits

_SORTS = {
    "-created_at": (Customer.created_at.desc(), Customer.id),
    "created_at": (Customer.created_at.asc(), Customer.id),
    "name": (func.lower(Customer.name).asc(), Customer.id),
    "-name": (func.lower(Customer.name).desc(), Customer.id),
}


class CustomerRepository(TenantRepository[Customer]):
    model = Customer

    def search(self, params: CustomerListParams) -> tuple[list[Customer], int]:
        stmt = self.scoped()

        if params.status == "active":
            stmt = stmt.where(Customer.archived_at.is_(None))
        elif params.status == "archived":
            stmt = stmt.where(Customer.archived_at.is_not(None))

        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            conditions: list[ColumnElement[bool]] = [
                Customer.name.ilike(pattern, escape="\\"),
                Customer.email.ilike(pattern, escape="\\"),
            ]
            if digits := phone_search_digits(params.q):
                conditions.append(Customer.phone.contains(digits, autoescape=True))
            stmt = stmt.where(or_(*conditions))

        if params.city:
            stmt = stmt.where(func.lower(Customer.city) == params.city.lower())

        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def find_active_by_phone(
        self, phone: str, *, exclude_id: uuid.UUID | None = None
    ) -> Customer | None:
        stmt = self.scoped().where(Customer.phone == phone, Customer.archived_at.is_(None))
        if exclude_id is not None:
            stmt = stmt.where(Customer.id != exclude_id)
        return self.db.scalar(stmt)

    def cities(self) -> list[str]:
        stmt = (
            select(func.min(Customer.city))
            .where(
                Customer.organization_id == self.organization_id,
                Customer.archived_at.is_(None),
                Customer.city.is_not(None),
            )
            .group_by(func.lower(Customer.city))
            .order_by(func.lower(Customer.city))
        )
        return [city for city in self.db.scalars(stmt) if city]

    def counts(self) -> tuple[int, int]:
        """(active, archived)"""
        archived = Customer.archived_at.is_not(None)
        row = self.db.execute(
            select(
                func.count().filter(~archived),
                func.count().filter(archived),
            ).where(Customer.organization_id == self.organization_id)
        ).one()
        return int(row[0]), int(row[1])
