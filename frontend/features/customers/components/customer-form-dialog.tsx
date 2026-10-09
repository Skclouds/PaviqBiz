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
  CUSTOMER_FIELDS,
  customerSchema,
  emptyCustomer,
  type CustomerFormOutput,
  type CustomerFormValues,
} from "@/features/customers/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { useT } from "@/lib/i18n";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import type { Customer } from "@/types/customer";
import { INDIAN_STATES } from "@/utils/india";
import { formatPhone } from "@/utils/phone";

function toFormValues(customer: Customer): CustomerFormValues {
  return {
    name: customer.name,
    phone: formatPhone(customer.phone),
    email: customer.email ?? "",
    gstin: customer.gstin ?? "",
    address: customer.address ?? "",
    city: customer.city ?? "",
    state: customer.state ?? "",
    notes: customer.notes ?? "",
  };
}

interface CustomerFormDialogProps {
  trigger: ReactNode;
  /** Edit this customer; omit to add a new one. */
  customer?: Customer;
  onSaved: (customer: Customer) => void;
}

export function CustomerFormDialog({ trigger, customer, onSaved }: CustomerFormDialogProps) {
  const editing = Boolean(customer);
  const { t } = useT();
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
  } = useForm<CustomerFormValues, unknown, CustomerFormOutput>({
    resolver: zodResolver(customerSchema),
    defaultValues: customer ? toFormValues(customer) : emptyCustomer,
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      reset(customer ? toFormValues(customer) : emptyCustomer);
      setFormError(null);
      setExistingId(null);
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setExistingId(null);
    try {
      const saved = customer
        ? await customerService.update(customer.id, values)
        : await customerService.create(values);
      toast.success(
        editing ? t("customers.form.updated") : t("customers.form.added", { name: saved.name }),
      );
      setOpen(false);
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === "CUSTOMER_PHONE_EXISTS") {
        setError("phone", { type: "server", message: error.message });
        const details = error.details as { customer_id?: string } | undefined;
        setExistingId(details?.customer_id ?? null);
        return;
      }
      setFormError(applyApiErrors(error, setError, CUSTOMER_FIELDS));
    }
  });

  const text = (
    name: (typeof CUSTOMER_FIELDS)[number],
    props: ComponentProps<typeof Input> = {},
  ) => (
    <Input
      id={`customer-${name}`}
      {...fieldAria(`customer-${name}`, errors[name]?.message)}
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
            <DialogTitle>
              {editing ? t("customers.form.editTitle") : t("customers.form.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("customers.form.description")}</DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />

          <FormField
            id="customer-name"
            label={t("customers.form.name")}
            required
            error={errors.name?.message}
          >
            {text("name", { autoFocus: true, autoComplete: "off" })}
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="customer-phone"
              label={t("customers.form.phone")}
              error={errors.phone?.message}
            >
              {text("phone", { type: "tel", inputMode: "tel", placeholder: "98765 43210" })}
              {existingId ? (
                <Link
                  href={`/customers/${existingId}`}
                  className="text-xs font-medium text-brand-blue hover:underline"
                >
                  {t("customers.form.openExisting")}
                </Link>
              ) : null}
            </FormField>
            <FormField
              id="customer-email"
              label={t("customers.form.email")}
              error={errors.email?.message}
            >
              {text("email", { type: "email", inputMode: "email" })}
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="customer-city"
              label={t("customers.form.city")}
              error={errors.city?.message}
            >
              {text("city")}
            </FormField>
            <FormField
              id="customer-state"
              label={t("customers.form.state")}
              error={errors.state?.message}
            >
              <Controller
                control={control}
                name="state"
                render={({ field }) => (
                  <Select value={field.value || undefined} onValueChange={field.onChange}>
                    <SelectTrigger id="customer-state" className="w-full">
                      <SelectValue placeholder={t("customers.form.chooseState")} />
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

          <FormField
            id="customer-address"
            label={t("customers.form.address")}
            error={errors.address?.message}
          >
            <Textarea
              id="customer-address"
              rows={2}
              {...fieldAria("customer-address", errors.address?.message)}
              {...register("address")}
            />
          </FormField>

          <FormField
            id="customer-gstin"
            label={t("customers.form.gstin")}
            error={errors.gstin?.message}
            hint={t("customers.form.gstinHint")}
          >
            {text("gstin", { className: "uppercase", autoCapitalize: "characters" })}
          </FormField>

          <FormField
            id="customer-notes"
            label={t("customers.form.notes")}
            error={errors.notes?.message}
          >
            <Textarea
              id="customer-notes"
              rows={2}
              placeholder={t("customers.form.notesPlaceholder")}
              {...fieldAria("customer-notes", errors.notes?.message)}
              {...register("notes")}
            />
          </FormField>

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {editing ? t("common.saveChanges") : t("customers.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
