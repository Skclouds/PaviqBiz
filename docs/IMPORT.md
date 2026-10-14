# Importing customers and products (Phase 21)

Moving from a notebook, Excel or another billing app is the first hurdle for a new business:
nobody wants to type 300 customers again. PaviqBiz reads an Excel or CSV file, checks every row
with the same rules as the normal forms, shows the result, and adds the rows only when the person
confirms.

## What can be imported

| List | Who can import | Required columns | Other columns |
| --- | --- | --- | --- |
| Customers | anyone with `customers:create` (owner and staff) | Name | Phone, Email, GSTIN, Address, City, State, Notes |
| Products & services | `products:manage` (owner) | Name, Price | Type, SKU, Unit, GST %, HSN/SAC, Track stock, Opening stock, Reorder level, Cost price (needs `purchases:manage`), Description |

- Column names are matched without regard to case or punctuation. Common names from other apps
  also work: "Party name", "Mobile No.", "Item code", "Sale price", "GST No.", "HSN/SAC" and so on.
  Common Hindi and Marathi names work too: नाम/नाव, मोबाइल/मोबाईल, पता/पत्ता, शहर, राज्य, कीमत/किंमत,
  दर, स्टॉक. The full list is in `backend/app/services/import_service.py`.
- Columns with other names are listed as "not imported" in the preview and ignored.
- Product values: `₹`, commas and `%` are removed ("₹1,250.50" → 1250.50, "18%" → 18). Type
  is product or service (blank = product). Track stock is yes/no, also हाँ/नहीं and होय/नाही; when
  blank, it is yes if an opening stock or reorder level is given.
- **Opening stock** goes through the normal opening-stock entry in the product's stock history,
  exactly as when a product is added by hand. It is never recorded as a made-up purchase.
- **Customer opening balances are not imported.** In PaviqBiz a customer's dues always come from
  real sales and payments, so the totals reconcile. Importing a balance would mean inventing
  invoices or payments. The import page says so and suggests recording old dues as a sale.

## Files

- Excel `.xlsx` (the first sheet) or CSV (comma, semicolon or tab; UTF-8, UTF-8 with BOM,
  UTF-16 or Windows-1252). Old `.xls` files are refused with a message telling the person to save
  as `.xlsx`.
- Limits: 2 MB, 2,000 data rows, 40 columns and 2,000 characters per cell. The first non-empty
  row is the header.
- Values are read as text. Formulas are never evaluated (the cached value Excel saved is used),
  and Excel's floats come back without noise (9876543210.0 → "9876543210").
- The file is sent as base64 inside JSON, so no multipart parser dependency is needed. It is
  never written to disk. Only its SHA-256 hash, its name and the checked rows are kept.
- The template (`GET /imports/{kind}/template.csv`) has the header row only, with a BOM so Excel
  shows Devanagari correctly. An example row would be imported by mistake if left in.

## How it works

1. **Preview** (`POST /imports/{kind}/preview`):
   - Every row is checked by the same Pydantic schema as the add form (`CustomerCreate` /
     `ProductCreate`), with friendly messages, so imported data meets the same rules as typed data.
   - Each row is **ready**, **duplicate** or **needs fixing**, with the reason for the last two.
   - The result is saved as an `import_batches` row (status `PREVIEWED`). Nothing is added to the
     business yet.
2. **Duplicates** (never imported):
   - Customers:
     - the same phone or GSTIN as an active customer, or as an earlier row in the file
     - for rows without a phone, the same name (case-insensitive)
   - Products: the same SKU or the same name as an active product, or as an earlier row.
   - If this exact file was imported before, the preview shows a warning with the date.
3. **Commit** (`POST /imports/{id}/commit`):
   - The ready rows are checked for duplicates again against the business as it is now, because
     someone may have added records since the preview.
   - Rows are created through `CustomerService.create` / `ProductService.create` with
     `commit=False`, so they get the same validation, the same unique-phone and SKU guards, the
     same cost-price permission check and the same per-record activity entry (with
     `source: "import"`).
   - Everything is saved in **one transaction**: all ready rows, or (on any failure) none.
   - The batch row is locked (`FOR UPDATE`), so two clicks can't import twice. A committed batch
     returns its result again instead of re-running (idempotent).
   - A preview expires after one hour (`IMPORT_EXPIRED`, 409).
   - One `import.completed` activity entry records the counts.
4. **History**: `GET /imports?kind=` returns the last 20 imports (who, when, file, counts).

## Housekeeping

The daily cleanup (`app/maintenance/cleanup.py`):

- deletes previews that were never confirmed, after one day
- clears the copied rows of finished imports after seven days

The summary stays as import history.

## Security and tenancy

- Every query is scoped to the active business; another business's batch id returns `404`.
  This is covered in `tests/test_tenant_isolation.py`.
- Permissions are checked per kind on every route: preview, commit, template and history. Staff
  can import customers but not products. A staff member can't commit an owner's product preview,
  and cost prices need `purchases:manage`.
- Row errors and stored rows contain only what the person uploaded. Nothing from other businesses
  is ever shown, and logs record only the batch id and counts, never row contents.

## Not included (next steps)

- Importing suppliers, opening customer balances (it needs a proper "opening balance" document
  type in the ledger), or past sales.
- Updating existing records from a file. Duplicates are skipped, never overwritten.
- Data export (all of a business's data as a ZIP of CSVs) is the natural companion and is the
  suggested next phase.
