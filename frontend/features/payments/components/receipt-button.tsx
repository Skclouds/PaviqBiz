"use client";

import { FileDown, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import { documentService, saveFile } from "@/services/document-service";
import type { Payment } from "@/types/sale";

/** Downloads the payment's receipt PDF. */
export function ReceiptButton({ payment }: { payment: Payment }) {
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      saveFile(await documentService.receipt(payment.id));
      toast.success("Receipt downloaded");
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : "We couldn't prepare the receipt. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => void download()}
      disabled={busy}
      aria-label={`Download receipt for payment of ${payment.amount} on ${payment.payment_date}`}
      title="Download receipt"
    >
      {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
    </Button>
  );
}
