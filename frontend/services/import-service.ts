import { api, download, v1 } from "@/services/api-client";
import { saveFile } from "@/services/document-service";
import type { ApiSuccess } from "@/types/api";
import type {
  ImportHistoryEntry,
  ImportPath,
  ImportPreview,
  ImportResult,
} from "@/types/data-import";

/** Matches the server's limit (backend/app/imports/spreadsheet.py). */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** The file's bytes as base64 (sent in JSON; the server reads it, nothing is stored as a file). */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export const importService = {
  /** Checks the file and returns every row's status. Nothing is added yet. */
  preview: async (kind: ImportPath, file: File) =>
    (
      await api.post<ApiSuccess<ImportPreview>>(
        v1(`/imports/${kind}/preview`),
        {
          filename: file.name,
          content_base64: await fileToBase64(file),
        },
        { timeoutMs: 60_000 },
      )
    ).data,

  /** Adds the ready rows, all together. Safe to repeat. */
  commit: async (id: string) =>
    (
      await api.post<ApiSuccess<ImportResult>>(v1(`/imports/${id}/commit`), undefined, {
        timeoutMs: 60_000,
      })
    ).data,

  history: async (kind: ImportPath, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<ImportHistoryEntry[]>>(v1("/imports"), { query: { kind }, signal }))
      .data,

  downloadTemplate: async (kind: ImportPath) => {
    const { blob, filename } = await download(v1(`/imports/${kind}/template.csv`));
    saveFile({ blob, filename: filename ?? `paviqbiz-${kind}-template.csv` });
  },
};
