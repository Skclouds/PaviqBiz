import { Directory, File, Paths } from "expo-file-system";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

import { refreshSession } from "@/lib/api";
import { config } from "@/lib/config";
import { tokenStore } from "@/lib/token-store";

/**
 * Invoice, receipt and statement PDFs and report CSVs, made by the server from saved records
 * (never on the phone).
 * They're downloaded into the app's private cache, opened or shared from there, and the folder
 * is wiped on sign-out.
 */
const FOLDER = "pb-docs";

export class DocumentError extends Error {
  constructor() {
    super("document_unavailable");
    this.name = "DocumentError";
  }
}

const folder = () => new Directory(Paths.cache, FOLDER);

function safeName(name: string): string {
  return name.replace(/[^\w.-]+/g, "_").slice(0, 80) || "document.pdf";
}

/** Downloads `path` (an API path such as /sales/{id}/invoice.pdf) with the person's session. */
export function downloadPdf(path: string, filename: string): Promise<File> {
  return downloadFile(path, filename, { download: "true" });
}

/** Any file the API serves (PDFs, report CSVs), into the private cache folder. */
export async function downloadFile(path: string, filename: string, query: Record<string, string> = {}): Promise<File> {
  const dir = folder();
  if (!dir.exists) dir.create({ idempotent: true });
  const target = new File(dir, safeName(filename));
  const qs = new URLSearchParams(query).toString();
  const url = `${config.apiUrl}${config.apiPrefix}${path}${qs ? `?${qs}` : ""}`;
  const attempt = () =>
    File.downloadFileAsync(url, target, {
      headers: { Authorization: `Bearer ${tokenStore.getAccess() ?? ""}` },
      idempotent: true,
    });
  try {
    return await attempt();
  } catch {
    // Usually an expired access token: refresh once (shared with other requests) and retry.
    if (!(await refreshSession())) throw new DocumentError();
    try {
      return await attempt();
    } catch {
      throw new DocumentError();
    }
  }
}

/** Opens the PDF in the phone's PDF viewer (Android), or the share sheet elsewhere. */
export async function openPdf(file: File): Promise<void> {
  if (Platform.OS === "android") {
    try {
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: file.contentUri,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION: the viewer may read only this file
        type: "application/pdf",
      });
      return;
    } catch {
      // No PDF viewer installed: fall back to the share sheet.
    }
  }
  await sharePdf(file);
}

export async function sharePdf(file: File, dialogTitle?: string): Promise<void> {
  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", dialogTitle, UTI: "com.adobe.pdf" });
}

/** A report as CSV: opens in Excel or Google Sheets, or goes to WhatsApp, email, Drive… */
export async function shareCsv(file: File, dialogTitle?: string): Promise<void> {
  await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle, UTI: "public.comma-separated-values-text" });
}

/** Called on sign-out: no invoice or receipt stays on the device for the next person. */
export function clearDocuments(): void {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Nothing to clear.
  }
}
