import { api, download, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { Report, ReportKind, ReportQuery } from "@/types/report";

export const reportService = {
  get: async (kind: ReportKind, query: ReportQuery, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Report>>(v1(`/reports/${kind}`), { query: { ...query }, signal }))
      .data,

  /** Saves the report as a CSV file (opens in Excel / Google Sheets). */
  downloadCsv: async (kind: ReportKind, query: ReportQuery) => {
    const { blob, filename } = await download(v1(`/reports/${kind}`), {
      query: { ...query, format: "csv" },
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename ?? `paviqbiz-${kind}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
