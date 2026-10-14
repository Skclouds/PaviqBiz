"""Customer and product import from Excel/CSV (Phase 21).

Two steps, so nothing is saved by accident:
1. preview: read the file, check every row with the same rules as the normal forms, find
   duplicates (already in PaviqBiz, or repeated in the file), and keep the result as a batch.
2. commit: re-check the ready rows against the business as it is now, then create them all in
   ONE transaction through the normal services (same validation, same audit). A batch can be
   committed once; a preview expires after an hour.

Opening stock goes through the existing opening-stock ledger entry. Customer opening balances
are deliberately not imported: they would need invoices or payments that never happened.
"""

import base64
import binascii
import hashlib
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import (
    ConflictError,
    FieldValidationError,
    NotFoundError,
    PermissionDeniedError,
)
from app.core.permissions import Permission
from app.imports.spreadsheet import SpreadsheetError, map_columns, read_spreadsheet
from app.models.base import utc_now
from app.models.customer import Customer
from app.models.data_import import ImportBatch, ImportKind, ImportStatus
from app.models.product import Product, ProductKind
from app.schemas.customer import CustomerCreate
from app.schemas.data_import import (
    ImportColumnOut,
    ImportHistoryOut,
    ImportPreviewOut,
    ImportResultOut,
    ImportRowOut,
    ImportUploadIn,
    RowError,
)
from app.schemas.product import ProductCreate
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.customer_service import CustomerService
from app.services.product_service import ProductService

logger = logging.getLogger("app.imports")

PREVIEW_TTL = timedelta(hours=1)

# Header names people actually use (incl. exports of other billing apps, Hindi and Marathi).
CUSTOMER_COLUMNS: dict[str, tuple[str, ...]] = {
    "name": ("Name", "Customer name", "Party name", "Customer", "Party", "Client name",
             "Business name", "नाम", "ग्राहक का नाम", "नाव", "ग्राहकाचे नाव"),
    "phone": ("Phone", "Mobile", "Mobile no", "Mobile number", "Phone number", "Contact",
              "Contact number", "WhatsApp", "WhatsApp number", "Phone no", "फ़ोन", "फोन",
              "मोबाइल", "मोबाईल"),
    "email": ("Email", "Email ID", "E-mail", "Email address", "ईमेल"),
    "gstin": ("GSTIN", "GST no", "GST number", "GSTIN/UIN", "GST", "GST IN"),
    "address": ("Address", "Billing address", "Street", "पता", "पत्ता"),
    "city": ("City", "Town", "Village", "शहर", "गाँव", "गाव"),
    "state": ("State", "State name", "राज्य"),
    "notes": ("Notes", "Note", "Remarks", "Comment", "टिप्पणी", "नोंद"),
}  # fmt: skip

PRODUCT_COLUMNS: dict[str, tuple[str, ...]] = {
    "name": ("Name", "Item name", "Product name", "Item", "Product", "नाम", "सामान", "नाव",
             "वस्तू"),
    "kind": ("Type", "Kind", "Item type", "Product/Service", "प्रकार"),
    "sku": ("SKU", "Item code", "Code", "Product code", "Barcode", "कोड"),
    "unit": ("Unit", "UOM", "Units", "Unit of measure", "इकाई", "यूनिट", "युनिट"),
    "price": ("Price", "Sale price", "Selling price", "Sales price", "Rate", "Unit price",
              "Price (excl. GST)", "कीमत", "किंमत", "दर"),
    "tax_rate": ("GST %", "GST", "GST rate", "Tax rate", "Tax %", "Tax", "GST (%)"),
    "hsn_code": ("HSN", "HSN code", "SAC", "HSN/SAC", "HSN SAC code", "HSN/SAC code"),
    "track_stock": ("Track stock", "Maintain stock", "Stock tracking"),
    "opening_stock": ("Opening stock", "Opening quantity", "Opening qty", "Stock",
                      "Current stock", "Quantity", "Qty", "स्टॉक"),
    "reorder_level": ("Reorder level", "Low stock alert", "Minimum stock", "Min stock",
                      "Reorder qty"),
    "cost_price": ("Cost price", "Purchase price", "Cost"),
    "description": ("Description", "Details", "विवरण", "वर्णन"),
}  # fmt: skip

TEMPLATE_HEADERS = {
    ImportKind.CUSTOMERS: ["Name", "Phone", "Email", "GSTIN", "Address", "City", "State", "Notes"],
    ImportKind.PRODUCTS: ["Name", "Type", "SKU", "Unit", "Price", "GST %", "HSN/SAC",
                          "Track stock", "Opening stock", "Reorder level", "Cost price",
                          "Description"],
}  # fmt: skip

REQUIRED = {ImportKind.CUSTOMERS: ("name",), ImportKind.PRODUCTS: ("name", "price")}
PERMISSION = {
    ImportKind.CUSTOMERS: Permission.CUSTOMERS_CREATE,
    ImportKind.PRODUCTS: Permission.PRODUCTS_MANAGE,
}
UNREADABLE = "The file couldn't be read. Please try again."
YES = {"yes", "y", "true", "1", "हाँ", "हां", "होय", "हो"}
NO = {"no", "n", "false", "0", "नहीं", "नाही"}
FIELD_LABELS = {
    "name": "Name", "phone": "Phone", "email": "Email", "gstin": "GSTIN", "address": "Address",
    "city": "City", "state": "State", "notes": "Notes", "kind": "Type", "sku": "SKU",
    "unit": "Unit", "price": "Price", "tax_rate": "GST %", "hsn_code": "HSN/SAC",
    "track_stock": "Track stock", "opening_stock": "Opening stock",
    "reorder_level": "Reorder level", "cost_price": "Cost price", "description": "Description",
}  # fmt: skip


def _number(text: str) -> str:
    """ "₹1,250.00" → "1250.00"; "18%" → "18". Left as text: the schema decides if it's valid."""
    return re.sub(r"[₹,\s%]|rs\.?|inr", "", text, flags=re.IGNORECASE)


def _friendly(error: dict[str, Any]) -> str:
    kind, message = error.get("type", ""), str(error.get("msg", ""))
    if kind == "missing":
        return "This is required"
    if kind.startswith("decimal") and "parsing" in kind:
        return "Enter a number, like 120 or 120.50"
    if kind == "decimal_max_places":
        return "Use at most 2 decimal places" if "2" in message else message
    if kind == "string_too_short":
        return "Too short: write at least 2 letters"
    if kind == "greater_than_equal":
        return "Can't be negative"
    if kind in ("less_than_equal", "string_too_long"):
        return "Too long or too large" if kind == "string_too_long" else "This number is too large"
    if kind == "value_error":
        return message.removeprefix("Value error, ")
    return message


@dataclass
class ParsedRow:
    row: int
    raw: dict[str, str]
    data: dict[str, Any] | None = None
    errors: list[RowError] | None = None
    note: str | None = None

    @property
    def status(self) -> str:
        if self.errors:
            return "error"
        return "duplicate" if self.note else "ready"


class ImportService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx

    # ---- permissions -------------------------------------------------------------------

    def require_access(self, kind: ImportKind) -> None:
        if not self.ctx.can(PERMISSION[kind]):
            raise PermissionDeniedError()

    # ---- templates ---------------------------------------------------------------------

    @staticmethod
    def template(kind: ImportKind) -> bytes:
        """Header row only (an example row would be imported if left in), with a BOM so Excel
        opens Devanagari correctly."""
        return ("﻿" + ",".join(TEMPLATE_HEADERS[kind]) + "\r\n").encode("utf-8")

    # ---- preview -------------------------------------------------------------------------

    def preview(self, kind: ImportKind, data: ImportUploadIn) -> ImportPreviewOut:
        self.require_access(kind)
        try:
            content = base64.b64decode(data.content_base64, validate=True)
        except (binascii.Error, ValueError):
            raise FieldValidationError([("file", UNREADABLE)]) from None
        try:
            sheet = read_spreadsheet(data.filename, content)
        except SpreadsheetError as exc:
            raise FieldValidationError([("file", str(exc))]) from None

        aliases = CUSTOMER_COLUMNS if kind is ImportKind.CUSTOMERS else PRODUCT_COLUMNS
        mapping = map_columns(sheet.headers, aliases)
        missing = [f for f in REQUIRED[kind] if f not in mapping.values()]
        if missing:
            names = ", ".join(FIELD_LABELS[f] for f in missing)
            raise FieldValidationError(
                [
                    (
                        "file",
                        f"The file needs a column for: {names}. "
                        "Download the template to see the column names.",
                    )
                ]
            )

        rows = [
            ParsedRow(
                row=number,
                raw={field: cells[index].strip() for index, field in mapping.items()},
            )
            for number, cells in sheet.rows
        ]
        for parsed in rows:
            self._validate(kind, parsed)
        self._mark_duplicates(kind, rows)

        digest = hashlib.sha256(content).hexdigest()
        previous = self.db.scalar(
            select(ImportBatch.committed_at)
            .where(
                ImportBatch.organization_id == self.ctx.organization.id,
                ImportBatch.kind == kind,
                ImportBatch.file_sha256 == digest,
                ImportBatch.status == ImportStatus.COMMITTED,
            )
            .order_by(ImportBatch.committed_at.desc())
            .limit(1)
        )
        batch = ImportBatch(
            organization_id=self.ctx.organization.id,
            kind=kind,
            status=ImportStatus.PREVIEWED,
            filename=data.filename[:200],
            file_sha256=digest,
            created_by_id=self.ctx.user.id,
            total_rows=len(rows),
            ready_rows=sum(r.status == "ready" for r in rows),
            duplicate_rows=sum(r.status == "duplicate" for r in rows),
            error_rows=sum(r.status == "error" for r in rows),
            rows=[self._stored(r) for r in rows],
            columns={sheet.headers[i]: f for i, f in mapping.items()},
        )
        self.db.add(batch)
        self.db.commit()
        logger.info(
            "import_previewed", extra={"import_batch_id": str(batch.id), "row_count": len(rows)}
        )
        return self._preview_view(batch, sheet.headers, previous)

    def _validate(self, kind: ImportKind, parsed: ParsedRow) -> None:
        raw = {k: v for k, v in parsed.raw.items() if v != ""}
        errors: list[RowError] = []
        values: dict[str, Any] = dict(raw)
        model: type[BaseModel]
        if kind is ImportKind.CUSTOMERS:
            model = CustomerCreate
        else:
            model = ProductCreate
            for key in ("price", "tax_rate", "opening_stock", "reorder_level", "cost_price"):
                if key in values:
                    values[key] = _number(values[key])
            kind_text = values.pop("kind", "").casefold()
            if kind_text in ("service", "services", "सेवा"):
                values["kind"] = ProductKind.SERVICE
            elif kind_text in ("", "product", "products", "goods", "item", "सामान", "वस्तू"):
                values["kind"] = ProductKind.PRODUCT
            else:
                errors.append(RowError(field="kind", message="Write product or service"))
            track = values.pop("track_stock", "").casefold()
            if track in YES:
                values["track_stock"] = True
            elif track in NO:
                values["track_stock"] = False
            elif track:
                errors.append(RowError(field="track_stock", message="Write yes or no"))
            elif values.get("kind") != ProductKind.SERVICE and (
                "opening_stock" in values or "reorder_level" in values
            ):
                values["track_stock"] = True  # a stock figure means they want it tracked
            if "cost_price" in values and not self.ctx.can(Permission.PURCHASES_MANAGE):
                errors.append(
                    RowError(field="cost_price", message="Only owners can set cost prices")
                )
        if not errors:
            try:
                validated = model.model_validate(values)
            except ValidationError as exc:
                for error in exc.errors():
                    field = str(error["loc"][0]) if error.get("loc") else "row"
                    errors.append(RowError(field=field, message=_friendly(dict(error))))
            else:
                parsed.data = validated.model_dump(mode="json")
        parsed.errors = errors or None

    def _mark_duplicates(self, kind: ImportKind, rows: list[ParsedRow]) -> None:
        org = self.ctx.organization.id
        candidates = [(r, r.data) for r in rows if r.data is not None]
        if kind is ImportKind.CUSTOMERS:
            existing = self.db.execute(
                select(Customer.name, Customer.phone, Customer.gstin).where(
                    Customer.organization_id == org, Customer.archived_at.is_(None)
                )
            ).all()
            by_phone = {p: n for n, p, _ in existing if p}
            by_gstin = {g: n for n, _, g in existing if g}
            names = {n.casefold() for n, _, _ in existing}
            seen_phone: dict[str, int] = {}
            seen_gstin: dict[str, int] = {}
            seen_name: dict[str, int] = {}
            for r, data in candidates:
                phone, gstin, name = data.get("phone"), data.get("gstin"), data["name"]
                key = name.casefold()
                if phone and phone in by_phone:
                    r.note = f"Already in PaviqBiz: {by_phone[phone]} uses this phone number"
                elif gstin and gstin in by_gstin:
                    r.note = f"Already in PaviqBiz: {by_gstin[gstin]} has this GSTIN"
                elif not phone and key in names:
                    r.note = f"A customer named {name} is already in PaviqBiz"
                elif phone and phone in seen_phone:
                    r.note = f"Same phone number as row {seen_phone[phone]}"
                elif gstin and gstin in seen_gstin:
                    r.note = f"Same GSTIN as row {seen_gstin[gstin]}"
                elif not phone and key in seen_name:
                    r.note = f"Same name as row {seen_name[key]}"
                if r.note is None:
                    if phone:
                        seen_phone[phone] = r.row
                    if gstin:
                        seen_gstin[gstin] = r.row
                    seen_name.setdefault(key, r.row)
        else:
            existing_products = self.db.execute(
                select(Product.name, Product.sku).where(
                    Product.organization_id == org, Product.archived_at.is_(None)
                )
            ).all()
            by_sku = {s.casefold(): n for n, s in existing_products if s}
            by_name = {n.casefold(): n for n, _ in existing_products}
            seen_sku: dict[str, int] = {}
            seen_pname: dict[str, int] = {}
            for r, data in candidates:
                sku = (data.get("sku") or "").casefold()
                key = data["name"].casefold()
                if sku and sku in by_sku:
                    r.note = f"Already in PaviqBiz: {by_sku[sku]} uses this SKU"
                elif key in by_name:
                    r.note = f"{by_name[key]} is already in PaviqBiz"
                elif sku and sku in seen_sku:
                    r.note = f"Same SKU as row {seen_sku[sku]}"
                elif key in seen_pname:
                    r.note = f"Same name as row {seen_pname[key]}"
                if r.note is None:
                    if sku:
                        seen_sku[sku] = r.row
                    seen_pname[key] = r.row

    @staticmethod
    def _stored(r: ParsedRow) -> dict[str, Any]:
        return {
            "row": r.row,
            "status": r.status,
            "raw": r.raw,
            "data": r.data if r.status == "ready" else None,
            "errors": [e.model_dump() for e in r.errors or []],
            "note": r.note,
        }

    # ---- commit --------------------------------------------------------------------------

    def _batch(self, batch_id: uuid.UUID, *, lock: bool = False) -> ImportBatch:
        stmt = select(ImportBatch).where(
            ImportBatch.id == batch_id, ImportBatch.organization_id == self.ctx.organization.id
        )
        batch = self.db.scalar(stmt.with_for_update() if lock else stmt)
        if batch is None:
            raise NotFoundError("We couldn't find this import.", code="IMPORT_NOT_FOUND")
        return batch

    def commit(self, batch_id: uuid.UUID) -> ImportResultOut:
        batch = self._batch(batch_id, lock=True)
        self.require_access(batch.kind)
        if batch.status is ImportStatus.COMMITTED:
            return self._result(batch)  # already done: safe to repeat, nothing is created twice
        if utc_now() - batch.created_at > PREVIEW_TTL:
            raise ConflictError(
                "This preview is more than an hour old. Upload the file again to check it.",
                code="IMPORT_EXPIRED",
            )
        # Re-check against the business as it is now (someone may have added records since).
        ready = [
            ParsedRow(row=r["row"], raw=r["raw"], data=r["data"])
            for r in batch.rows
            if r["status"] == "ready" and r["data"]
        ]
        self._mark_duplicates(batch.kind, ready)
        to_create = [r for r in ready if r.note is None]
        details: dict[str, object] = {"source": "import", "import_batch_id": str(batch.id)}
        if batch.kind is ImportKind.CUSTOMERS:
            customers = CustomerService(self.db, self.ctx)
            for r in to_create:
                customers.create(CustomerCreate.model_validate(r.data), commit=False,
                                 activity_details=details)  # fmt: skip
        else:
            products = ProductService(self.db, self.ctx)
            for r in to_create:
                products.create(ProductCreate.model_validate(r.data), commit=False,
                                activity_details=details)  # fmt: skip
        now = utc_now()
        newly_duplicate = {r.row: r.note for r in ready if r.note}
        for stored in batch.rows:
            if stored["row"] in newly_duplicate:
                stored["status"], stored["note"] = "duplicate", newly_duplicate[stored["row"]]
        batch.rows = list(batch.rows)  # mark the JSON column changed
        batch.status = ImportStatus.COMMITTED
        batch.created_count = len(to_create)
        batch.duplicate_rows += len(newly_duplicate)
        batch.ready_rows = len(to_create)
        batch.committed_at = now
        record_activity(
            self.db,
            "import.completed",
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="import_batch",
            entity_id=batch.id,
            details={
                "kind": batch.kind.value,
                "created": len(to_create),
                "skipped_duplicates": batch.duplicate_rows,
                "skipped_errors": batch.error_rows,
            },
            ip_address=self.ctx.client.ip_address,
        )
        self.db.commit()  # all rows, or (on any failure above) none
        logger.info(
            "import_committed",
            extra={"import_batch_id": str(batch.id), "created_count": len(to_create)},
        )
        return self._result(batch)

    # ---- views ---------------------------------------------------------------------------

    def history(self, kind: ImportKind | None) -> list[ImportHistoryOut]:
        stmt = (
            select(ImportBatch)
            .where(ImportBatch.organization_id == self.ctx.organization.id)
            .order_by(ImportBatch.created_at.desc())
            .limit(20)
        )
        if kind is not None:
            self.require_access(kind)
            stmt = stmt.where(ImportBatch.kind == kind)
        elif not any(self.ctx.can(p) for p in PERMISSION.values()):
            raise PermissionDeniedError()
        return [ImportHistoryOut.model_validate(b) for b in self.db.scalars(stmt)]

    def get_preview(self, batch_id: uuid.UUID) -> ImportPreviewOut:
        batch = self._batch(batch_id)
        self.require_access(batch.kind)
        return self._preview_view(batch, list(batch.columns), None)

    @staticmethod
    def _preview_view(batch: ImportBatch, headers: list[str], previous: Any) -> ImportPreviewOut:
        return ImportPreviewOut(
            id=batch.id,
            kind=batch.kind,
            status=batch.status,
            filename=batch.filename,
            total_rows=batch.total_rows,
            ready_rows=batch.ready_rows,
            duplicate_rows=batch.duplicate_rows,
            error_rows=batch.error_rows,
            columns=[ImportColumnOut(header=h, field=batch.columns.get(h)) for h in headers],
            previously_imported_at=previous,
            expires_at=batch.created_at + PREVIEW_TTL,
            rows=[
                ImportRowOut(
                    row=r["row"],
                    status=r["status"],
                    values=r["raw"],
                    errors=[RowError(**e) for e in r["errors"]],
                    note=r["note"],
                )
                for r in batch.rows
            ],
        )

    @staticmethod
    def _result(batch: ImportBatch) -> ImportResultOut:
        return ImportResultOut(
            id=batch.id,
            kind=batch.kind,
            created_count=batch.created_count or 0,
            skipped_duplicates=batch.duplicate_rows,
            skipped_errors=batch.error_rows,
            committed_at=batch.committed_at,
        )
