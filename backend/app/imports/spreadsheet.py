"""Reading an uploaded spreadsheet (Excel .xlsx or CSV) into rows of text, safely.

Kept free of database code. Limits stop oversized or hostile files early; values are read as
plain text (formulas are never evaluated or stored), and numbers Excel turned into floats are
converted back without float noise (9876543210.0 → "9876543210").
"""

import csv
import io
import re
import zipfile
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

MAX_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_ROWS = 2000
MAX_COLUMNS = 40
MAX_CELL = 2000  # characters
# .xlsx (zip) safety limits: what the file may expand to once unzipped.
MAX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024  # 40 MB
MAX_COMPRESSION_RATIO = 100
MAX_ZIP_ENTRIES = 200


class SpreadsheetError(ValueError):
    """The file can't be read. The message is shown to the person."""


@dataclass(frozen=True)
class Sheet:
    headers: list[str]  # as written in the file
    rows: list[tuple[int, list[str]]]  # (spreadsheet row number, cells)


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else format(Decimal(str(value)), "f")
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value).strip()[:MAX_CELL]


def _decode(data: bytes) -> str:
    """UTF-8 (with or without BOM), UTF-16 (Excel's "Unicode text"), else Windows-1252."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def _read_csv(data: bytes) -> list[list[str]]:
    text = _decode(data)
    sample = text[:4096]
    try:
        dialect: type[csv.Dialect] | csv.Dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    return [[c.strip()[:MAX_CELL] for c in row] for row in csv.reader(io.StringIO(text), dialect)]


def _check_zip_limits(data: bytes) -> None:
    """An .xlsx is a zip. A 2 MB upload can inflate to gigabytes (a "zip bomb") and openpyxl
    loads shared strings fully into memory, so check the declared sizes before opening it.
    Zip headers can lie, so this is a cheap first gate, not the only limit."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
    except (zipfile.BadZipFile, ValueError) as exc:
        raise SpreadsheetError(
            "We couldn't open this Excel file. Save it again as .xlsx (or .csv) and try again."
        ) from exc
    if len(entries) > MAX_ZIP_ENTRIES:
        raise SpreadsheetError("This Excel file has too many parts. Save it as .csv and try again.")
    total = 0
    for entry in entries:
        total += entry.file_size
        ratio = entry.file_size / max(entry.compress_size, 1)
        if total > MAX_UNCOMPRESSED_BYTES or (
            entry.file_size > 1024 * 1024 and ratio > MAX_COMPRESSION_RATIO
        ):
            raise SpreadsheetError(
                "This Excel file is too large once opened. Split it into smaller files or save "
                "it as .csv."
            )


def _read_xlsx(data: bytes) -> list[list[str]]:
    from openpyxl import load_workbook  # only needed for Excel files

    _check_zip_limits(data)
    try:
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:  # corrupt zip, wrong format, password-protected …
        raise SpreadsheetError(
            "We couldn't open this Excel file. Save it again as .xlsx (or .csv) and try again."
        ) from exc
    try:
        sheet = workbook.worksheets[0]
        rows: list[list[str]] = []
        for values in sheet.iter_rows(values_only=True, max_col=MAX_COLUMNS):
            cells = [_cell_text(v) for v in values]
            while cells and not cells[-1]:  # read-only mode pads rows out to max_col
                cells.pop()
            rows.append(cells)
            if len(rows) > MAX_ROWS + 50:  # header + blank rows; stop reading huge sheets early
                break
        return rows
    finally:
        workbook.close()


def read_spreadsheet(filename: str, data: bytes) -> Sheet:
    if not data:
        raise SpreadsheetError("The file is empty.")
    if len(data) > MAX_BYTES:
        raise SpreadsheetError("The file is larger than 2 MB. Split it into smaller files.")
    name = filename.lower()
    if name.endswith(".xlsx"):
        if not data.startswith(b"PK"):
            raise SpreadsheetError("This doesn't look like an Excel (.xlsx) file.")
        raw = _read_xlsx(data)
    elif name.endswith(".csv") or name.endswith(".txt"):
        raw = _read_csv(data)
    elif name.endswith(".xls"):
        raise SpreadsheetError(
            "Old Excel files (.xls) aren't supported. In Excel choose Save As → .xlsx, then upload."
        )
    else:
        raise SpreadsheetError("Upload an Excel (.xlsx) or CSV (.csv) file.")

    numbered = [(i + 1, row) for i, row in enumerate(raw)]
    non_empty = [(n, row) for n, row in numbered if any(c.strip() for c in row)]
    if not non_empty:
        raise SpreadsheetError("The file has no data.")
    header_number, headers = non_empty[0]
    width = len(headers)
    rows = [(n, (row + [""] * width)[:width]) for n, row in non_empty[1:] if n > header_number]
    if not rows:
        raise SpreadsheetError("The file has a header row but no data rows.")
    if len(rows) > MAX_ROWS:
        raise SpreadsheetError(
            f"The file has {len(rows):,} rows. Import at most {MAX_ROWS:,} rows at a time."
        )
    return Sheet(headers=[h.strip() for h in headers], rows=rows)


def normalise_header(text: str) -> str:
    """ "GST No." → "gstno", "Sale Price (₹)" → "saleprice"; Hindi/Marathi letters are kept."""
    return re.sub(r"[\s.,\-_/()\[\]#%:₹'\"*]+", "", text.casefold())


def map_columns(headers: list[str], aliases: dict[str, tuple[str, ...]]) -> dict[int, str]:
    """Column index → field, using the first matching header for each field."""
    lookup = {normalise_header(alias): field for field, names in aliases.items() for alias in names}
    mapping: dict[int, str] = {}
    for index, header in enumerate(headers):
        field = lookup.get(normalise_header(header))
        if field and field not in mapping.values():
            mapping[index] = field
    return mapping
