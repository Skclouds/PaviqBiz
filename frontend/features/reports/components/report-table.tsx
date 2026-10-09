import { Fragment } from "react";

import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Cell, ColumnType, Report, ReportColumn } from "@/types/report";
import { formatDate, formatQuantity } from "@/utils/format";

// Reports show paise: "₹1,234.50", unlike the rounded figures elsewhere in the app.
const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
});
const monthFormat = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" });
const NUMERIC: ColumnType[] = ["money", "number", "quantity", "percent"];

export function formatCell(value: Cell, type: ColumnType): string {
  if (value === null || value === "") return "—";
  switch (type) {
    case "money":
      return money.format(Number(value));
    case "number":
      return Number(value).toLocaleString("en-IN");
    case "quantity":
      return formatQuantity(String(value));
    case "percent":
      return `${value}%`;
    case "date":
      return formatDate(String(value));
    case "month": {
      const [y, m] = String(value).split("-").map(Number);
      return monthFormat.format(new Date(y, m - 1, 1));
    }
    default:
      return String(value);
  }
}

function ValueCell({ column, value, bold }: { column: ReportColumn; value: Cell; bold?: boolean }) {
  return (
    <TableCell
      className={cn(
        NUMERIC.includes(column.type) && "text-right tabular-nums",
        bold && "font-semibold",
        "whitespace-nowrap first:pl-4",
      )}
    >
      {formatCell(value, column.type)}
    </TableCell>
  );
}

/**
 * Renders any report. A report whose first column is "section" (the business summary) is
 * shown as grouped rows with a heading per section.
 */
export function ReportTable({ report }: { report: Report }) {
  const sectioned = report.columns[0]?.key === "section";
  const columns = sectioned ? report.columns.slice(1) : report.columns;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead
              key={column.key}
              className={cn(
                "whitespace-nowrap first:pl-4",
                NUMERIC.includes(column.type) && "text-right",
              )}
            >
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.rows.map((row, index) => {
          const section = sectioned ? String(row.section) : null;
          const newSection = section !== null && section !== report.rows[index - 1]?.section;
          return (
            <Fragment key={index}>
              {newSection ? (
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableCell
                    colSpan={columns.length}
                    className="pl-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    {section}
                  </TableCell>
                </TableRow>
              ) : null}
              <TableRow>
                {columns.map((column) => (
                  <ValueCell key={column.key} column={column} value={row[column.key] ?? null} />
                ))}
              </TableRow>
            </Fragment>
          );
        })}
      </TableBody>
      {report.totals ? (
        <TableFooter>
          <TableRow>
            {columns.map((column, index) =>
              index === 0 ? (
                // The label cell, whatever the column's type (e.g. "GST rate").
                <ValueCell
                  key={column.key}
                  column={{ ...column, type: "text" }}
                  value="Total"
                  bold
                />
              ) : (
                <ValueCell
                  key={column.key}
                  column={column}
                  value={report.totals?.[column.key] ?? ""}
                  bold
                />
              ),
            )}
          </TableRow>
        </TableFooter>
      ) : null}
    </Table>
  );
}
