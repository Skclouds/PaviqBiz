"use client";

import { ClipboardCheck, Loader2, Minus, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { stockAfter } from "@/features/inventory/stock-math";
import { ApiError } from "@/services/api-client";
import { inventoryService } from "@/services/inventory-service";
import type { AdjustMode } from "@/types/inventory";
import type { Product } from "@/types/sale";
import { formatQuantity } from "@/utils/format";
import { parseScaled } from "@/utils/money";

const MODES: Record<
  AdjustMode,
  { tab: string; title: string; quantityLabel: string; notePlaceholder: string; submit: string }
> = {
  add: {
    tab: "Received",
    title: "Stock received",
    quantityLabel: "Quantity received",
    notePlaceholder: "Supplier, bill no. (optional)",
    submit: "Add to stock",
  },
  remove: {
    tab: "Remove",
    title: "Remove stock",
    quantityLabel: "Quantity to remove",
    notePlaceholder: "Damaged, expired, own use… (optional)",
    submit: "Remove from stock",
  },
  set: {
    tab: "Count",
    title: "Set stock count",
    quantityLabel: "Counted quantity",
    notePlaceholder: "e.g. Monthly count (optional)",
    submit: "Save count",
  },
};

const ICONS = { add: Plus, remove: Minus, set: ClipboardCheck } as const;

export interface AdjustTarget {
  product: Product;
  mode: AdjustMode;
}

interface AdjustStockDialogProps {
  /** null = closed. */
  target: AdjustTarget | null;
  onClose: () => void;
  onSaved: (product: Product) => void;
}

export function AdjustStockDialog({ target, onClose, onSaved }: AdjustStockDialogProps) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        {target ? (
          // Keyed so every opening starts with a fresh form.
          <AdjustStockForm
            key={`${target.product.id}-${target.mode}`}
            product={target.product}
            initialMode={target.mode}
            onDone={(product) => {
              onSaved(product);
              onClose();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AdjustStockForm({
  product,
  initialMode,
  onDone,
}: {
  product: Product;
  initialMode: AdjustMode;
  onDone: (product: Product) => void;
}) {
  const id = useId();
  const { can } = useSession();
  // Staff can record deliveries; removing stock or overwriting a count is for owners.
  const canAdjust = can("inventory:adjust");
  const [mode, setMode] = useState<AdjustMode>(canAdjust ? initialMode : "add");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const config = MODES[mode];
  const Icon = ICONS[mode];
  const trimmed = quantity.trim();
  const preview = trimmed ? stockAfter(product.stock_quantity, mode, trimmed) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseScaled(trimmed, 3);
    if (parsed === null || (mode !== "set" && parsed === 0n)) {
      setQuantityError(
        parsed === null ? "Enter a number (up to 3 decimals)" : "Must be more than 0",
      );
      return;
    }
    setQuantityError(null);
    setFormError(null);
    setSaving(true);
    try {
      const result = await inventoryService.adjust(product.id, {
        mode,
        quantity: trimmed,
        reason: note.trim() || undefined,
      });
      const updated = result.data.product;
      toast.success(
        result.data.transaction
          ? `${updated.name}: ${formatQuantity(updated.stock_quantity, updated.unit)} in stock`
          : "Stock already matches the count",
      );
      onDone(updated);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Could not update stock.");
    } finally {
      setSaving(false);
    }
  };

  const quantityId = `${id}-quantity`;
  const noteId = `${id}-note`;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{config.title}</DialogTitle>
        <DialogDescription>
          {product.name} · now {formatQuantity(product.stock_quantity, product.unit)}
        </DialogDescription>
      </DialogHeader>
      <FormAlert message={formError} />

      {canAdjust ? (
        <Tabs value={mode} onValueChange={(value) => setMode(value as AdjustMode)}>
          <TabsList className="w-full">
            {(Object.keys(MODES) as AdjustMode[]).map((m) => (
              <TabsTrigger key={m} value={m}>
                {MODES[m].tab}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}

      <FormField
        id={quantityId}
        label={`${config.quantityLabel} (${product.unit})`}
        required
        error={quantityError ?? undefined}
      >
        <Input
          id={quantityId}
          autoFocus
          inputMode="decimal"
          placeholder="0"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          {...fieldAria(quantityId, quantityError ?? undefined)}
        />
      </FormField>
      <FormField id={noteId} label="Note">
        <Input
          id={noteId}
          maxLength={200}
          placeholder={config.notePlaceholder}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>

      {preview !== null ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" aria-live="polite">
          New stock:{" "}
          <span className="font-semibold tabular-nums">
            {formatQuantity(preview, product.unit)}
          </span>
          {preview.startsWith("-") ? <span className="text-destructive"> (below zero)</span> : null}
        </p>
      ) : null}

      <DialogFooter>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Icon />}
          {config.submit}
        </Button>
      </DialogFooter>
    </form>
  );
}
