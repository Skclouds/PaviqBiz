import { formatBusinessDate, formatINR } from "@/lib/format";
import type { ReportCell, ReportColumnType } from "@/lib/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A report cell as text. Values arrive pre-computed from the server; this only formats them. */
export function formatCell(value: ReportCell, type: ReportColumnType): string {
  if (value === null || value === "") return "—";
  const text = String(value);
  switch (type) {
    case "money":
      return formatINR(text);
    case "date":
      return formatBusinessDate(text);
    case "month": {
      const m = /^(\d{4})-(\d{2})/.exec(text);
      return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : text;
    }
    case "percent":
      return `${text}%`;
    default:
      return text;
  }
}
