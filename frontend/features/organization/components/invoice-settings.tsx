"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/features/auth/session-provider";
import { useApiResource } from "@/hooks/use-api-resource";
import { applyApiErrors } from "@/lib/form-errors";
import { organizationService } from "@/services/organization-service";
import type { Organization } from "@/types/auth";

// Same rule as the API: GST invoice numbers use letters, digits, "-" and "/" (max 16 in all).
export const invoicePrefixSchema = z
  .string()
  .trim()
  .min(1, "Enter a prefix, e.g. S- or INV-")
  .max(8, "Up to 8 characters")
  .regex(/^[A-Za-z0-9/-]*$/, "Use only letters, numbers, - or /")
  .regex(/[A-Za-z/-]$/, "End with a letter, - or / so the number stays clear (e.g. INV-)");

const schema = z.object({
  invoice_prefix: invoicePrefixSchema,
  bank_details: z.string().trim().max(500, "Up to 500 characters"),
  invoice_terms: z.string().trim().max(1000, "Up to 1,000 characters"),
});
type Values = z.infer<typeof schema>;
const FIELDS = ["invoice_prefix", "bank_details", "invoice_terms"] as const;

function toValues(org: Organization): Values {
  return {
    invoice_prefix: org.invoice_prefix,
    bank_details: org.bank_details ?? "",
    invoice_terms: org.invoice_terms ?? "",
  };
}

/** Settings → Business: what's printed on invoices besides the business details. */
export function InvoiceSettings() {
  const { can } = useSession();
  const editable = can("organization:update");
  const { data, error, loading, reload } = useApiResource(organizationService.getCurrent);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Invoices</CardTitle>
        <CardDescription>
          {editable
            ? "Numbering, payment details and terms printed on your invoices."
            : "Only an owner can change invoice settings."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState onRetry={reload} />
        ) : loading || !data ? (
          <div className="grid gap-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-20" />
          </div>
        ) : (
          <InvoiceSettingsForm key={data.id} organization={data} readOnly={!editable} />
        )}
      </CardContent>
    </Card>
  );
}

function InvoiceSettingsForm({
  organization,
  readOnly,
}: {
  organization: Organization;
  readOnly: boolean;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(organization) });
  const prefix = useWatch({ control, name: "invoice_prefix" });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const updated = await organizationService.updateCurrent(values);
      reset(toValues(updated));
      toast.success("Invoice settings saved");
    } catch (error) {
      setFormError(applyApiErrors(error, setError, FIELDS));
    }
  });

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormAlert message={formError} />
      <FormField
        id="invoice_prefix"
        label="Invoice number prefix"
        error={errors.invoice_prefix?.message}
        hint={`Next invoices look like ${(prefix || "S-").trim()}0012. Existing invoices keep their numbers.`}
      >
        <Input
          id="invoice_prefix"
          className="max-w-40"
          disabled={readOnly}
          maxLength={8}
          {...fieldAria("invoice_prefix", errors.invoice_prefix?.message)}
          {...register("invoice_prefix")}
        />
      </FormField>
      <FormField
        id="bank_details"
        label="Payment details"
        error={errors.bank_details?.message}
        hint="Bank account, IFSC and UPI ID, so customers know how to pay you."
      >
        <Textarea
          id="bank_details"
          rows={3}
          disabled={readOnly}
          placeholder={"HDFC Bank · A/c 50100012345678 · IFSC HDFC0001234\nUPI: yourshop@hdfcbank"}
          {...fieldAria("bank_details", errors.bank_details?.message)}
          {...register("bank_details")}
        />
      </FormField>
      <FormField
        id="invoice_terms"
        label="Terms and notes"
        error={errors.invoice_terms?.message}
        hint="Printed at the bottom of every invoice."
      >
        <Textarea
          id="invoice_terms"
          rows={3}
          disabled={readOnly}
          placeholder="Goods once sold will not be taken back."
          {...fieldAria("invoice_terms", errors.invoice_terms?.message)}
          {...register("invoice_terms")}
        />
      </FormField>
      {readOnly ? null : (
        <div>
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : null}
            Save invoice settings
          </Button>
        </div>
      )}
    </form>
  );
}
