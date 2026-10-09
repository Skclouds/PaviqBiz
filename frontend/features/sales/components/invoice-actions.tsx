"use client";

import { Download, Loader2, Printer, Share2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import {
  canShareFiles,
  documentService,
  saveFile,
  shareFile,
  showFile,
} from "@/services/document-service";
import type { Sale } from "@/types/sale";

type Busy = "download" | "print" | "share" | null;

const noSubscribe = () => () => {};

/** Download, print or share the sale's invoice PDF (built by the server from the saved sale). */
export function InvoiceActions({ sale }: { sale: Sale }) {
  const [busy, setBusy] = useState<Busy>(null);
  // Only known in the browser; false while rendering on the server.
  const shareable = useSyncExternalStore(noSubscribe, canShareFiles, () => false);
  const label = sale.invoice_title.toLowerCase();

  const run = async (kind: Exclude<Busy, null>) => {
    // Open the tab now, inside the click, so pop-up blockers allow it.
    const tab = kind === "print" ? window.open("", "_blank") : null;
    setBusy(kind);
    try {
      const file = await documentService.invoice(sale.id, sale.invoice_number);
      if (kind === "download") {
        saveFile(file);
        toast.success(`${sale.invoice_title} ${sale.invoice_number} downloaded`);
      } else if (kind === "print") {
        showFile(file, tab);
      } else if (await shareFile(file, `${sale.invoice_title} ${sale.invoice_number}`)) {
        toast.success("Invoice shared");
      }
    } catch (error) {
      tab?.close();
      toast.error(
        error instanceof ApiError
          ? error.message
          : `We couldn't prepare the ${label}. Please try again.`,
      );
    } finally {
      setBusy(null);
    }
  };

  const icon = (kind: Exclude<Busy, null>, Icon: typeof Download) =>
    busy === kind ? <Loader2 className="animate-spin" /> : <Icon />;

  return (
    <>
      <Button onClick={() => void run("download")} disabled={busy !== null}>
        {icon("download", Download)} Download PDF
      </Button>
      <Button variant="outline" onClick={() => void run("print")} disabled={busy !== null}>
        {icon("print", Printer)} Print
      </Button>
      {shareable ? (
        <Button variant="outline" onClick={() => void run("share")} disabled={busy !== null}>
          {icon("share", Share2)} Share
        </Button>
      ) : null}
    </>
  );
}
