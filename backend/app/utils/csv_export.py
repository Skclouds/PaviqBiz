"""Reports as CSV that opens cleanly in Excel / Google Sheets."""

import csv
import io
import re

from app.schemas.report import Cell, ColumnType, ReportOut

# Text starting with these is run as a formula by spreadsheet apps (CSV injection).
_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def _safe_text(value: Cell) -> Cell:
    if isinstance(value, str) and value.startswith(_FORMULA_START):
        return f"'{value}"
    return value


def report_to_csv(report: ReportOut) -> str:
    buffer = io.StringIO()
    # BOM so Excel reads UTF-8 (₹, names in Hindi/Marathi…) correctly.
    buffer.write("\ufeff")
    writer = csv.writer(buffer)
    writer.writerow([report.title])
    if report.date_from and report.date_to:
        writer.writerow([f"{report.date_from.isoformat()} to {report.date_to.isoformat()}"])
    writer.writerow([])
    writer.writerow([c.label for c in report.columns])
    text_keys = {c.key for c in report.columns if c.type is ColumnType.TEXT}
    for row in [*report.rows, *([report.totals] if report.totals else [])]:
        writer.writerow(
            [
                _safe_text(row.get(c.key)) if c.key in text_keys else row.get(c.key)
                for c in report.columns
            ]
        )
    for note in report.notes:
        writer.writerow([])
        writer.writerow([note])
    return buffer.getvalue()


def csv_filename(report: ReportOut) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", report.title.lower()).strip("-")
    if report.date_from and report.date_to:
        slug += f"-{report.date_from.isoformat()}-to-{report.date_to.isoformat()}"
    return f"paviqbiz-{slug}.csv"
