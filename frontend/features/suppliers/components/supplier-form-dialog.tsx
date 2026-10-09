"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  SUPPLIER_FIELDS,
  supplierSchema,
  emptySupplier,
  type SupplierFormOutput,
  type SupplierFormValues,
} from "@/features/suppliers/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { ApiError } from "@/services/api-client";
import { supplierService } from "@/services/purchase-service";
import type { Supplier } from "@/types/purchase";
import { INDIAN_STATES } from "@/utils/india";
import { formatPhone } from "@/utils/phone";

function toFormValues(supplier: Supplier): SupplierFormValues {
  return {
    name: supplier.name,
    phone: formatPhone(supplier.phone),
    email: supplier.email ?? "",
    gstin: supplier.gstin ?? "",
    address: supplier.address ?? "",
    city: supplier.city ?? "",
    state: supplier.state ?? "",
    notes: supplier.notes ?? "",
  };
}

interface SupplierFormDialogProps {
  trigger: ReactNode;
  /** Edit this supplier; omit to add a new one. */
  supplier?: Supplier;
  onSaved: (supplier: Supplier) => void;
}

export function SupplierFormDialog({ trigger, supplier, onSaved }: SupplierFormDialogProps) {
  const editing = Boolean(supplier);
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<SupplierFormValues, unknown, SupplierFormOutput>({
    resolver: zodResolver(supplierSchema),
    defaultValues: supplier ? toFormValues(supplier) : emptySupplier,
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      reset(supplier ? toFormValues(supplier) : emptySupplier);
      setFormError(null);
      setExistingId(null);
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setExistingId(null);
    try {
      const saved = supplier
        ? await supplierService.update(supplier.id, values)
        : await supplierService.create(values);
      toast.success(editing ? "Supplier updated" : `${saved.name} added`);
      setOpen(false);
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === "SUPPLIER_GSTIN_EXISTS") {
        setError("gstin", { type: "server", message: error.message });
        const details = error.details as { supplier_id?: string } | undefined;
        setExistingId(details?.supplier_id ?? null);
        return;
      }
      setFormError(applyApiErrors(error, setError, SUPPLIER_FIELDS));
    }
  });

  const text = (
    name: (typeof SUPPLIER_FIELDS)[number],
    props: ComponentProps<typeof Input> = {},
  ) => (
    <Input
      id={`supplier-${name}`}
      {...fieldAria(`supplier-${name}`, errors[name]?.message)}
      {...props}
      {...register(name)}
    />
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit supplier" : "Add a supplier"}</DialogTitle>
            <DialogDescription>
              Only the name is required. Add the GSTIN if they bill you with GST.
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />

          <FormField id="supplier-name" label="Name" required error={errors.name?.message}>
            {text("name", { autoFocus: true, autoComplete: "off" })}
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="supplier-phone" label="Phone" error={errors.phone?.message}>
              {text("phone", { type: "tel", inputMode: "tel", placeholder: "98765 43210" })}
            </FormField>
            <FormField id="supplier-email" label="Email" error={errors.email?.message}>
              {text("email", { type: "email", inputMode: "email" })}
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="supplier-city" label="City" error={errors.city?.message}>
              {text("city")}
            </FormField>
            <FormField id="supplier-state" label="State" error={errors.state?.message}>
              <Controller
                control={control}
                name="state"
                render={({ field }) => (
                  <Select value={field.value || undefined} onValueChange={field.onChange}>
                    <SelectTrigger id="supplier-state" className="w-full">
                      <SelectValue placeholder="Choose state" />
                    </SelectTrigger>
                    <SelectContent>
                      {INDIAN_STATES.map((state) => (
                        <SelectItem key={state} value={state}>
                          {state}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
          </div>

          <FormField id="supplier-address" label="Address" error={errors.address?.message}>
            <Textarea
              id="supplier-address"
              rows={2}
              {...fieldAria("supplier-address", errors.address?.message)}
              {...register("address")}
            />
          </FormField>

          <FormField
            id="supplier-gstin"
            label="GSTIN"
            error={errors.gstin?.message}
            hint="From their bills. It decides CGST + SGST or IGST on purchases."
          >
            {text("gstin", { className: "uppercase", autoCapitalize: "characters" })}
            {existingId ? (
              <Link
                href={`/suppliers/${existingId}`}
                className="text-xs font-medium text-brand-blue hover:underline"
              >
                Open the existing supplier →
              </Link>
            ) : null}
          </FormField>

          <FormField id="supplier-notes" label="Notes" error={errors.notes?.message}>
            <Textarea
              id="supplier-notes"
              rows={2}
              placeholder="e.g. Delivers on Tuesdays, 30 days credit"
              {...fieldAria("supplier-notes", errors.notes?.message)}
              {...register("notes")}
            />
          </FormField>

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {editing ? "Save changes" : "Add supplier"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
