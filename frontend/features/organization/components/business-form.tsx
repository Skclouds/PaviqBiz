"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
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
  businessSchema,
  emptyBusiness,
  type BusinessOutput,
  type BusinessValues,
} from "@/features/organization/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { BUSINESS_TYPES, INDIAN_STATES } from "@/utils/india";

const FIELDS = [
  "name",
  "business_type",
  "phone",
  "email",
  "address",
  "city",
  "state",
  "gstin",
] as const;

interface BusinessFormProps {
  defaultValues?: BusinessValues;
  submitLabel: string;
  onSubmit: (values: BusinessOutput) => Promise<void>;
  /** Show only the essentials (onboarding); the rest can be filled in later in Settings. */
  compact?: boolean;
  readOnly?: boolean;
  secondaryAction?: ReactNode;
}

export function BusinessForm({
  defaultValues = emptyBusiness,
  submitLabel,
  onSubmit,
  compact = false,
  readOnly = false,
  secondaryAction,
}: BusinessFormProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<BusinessValues, unknown, BusinessOutput>({
    resolver: zodResolver(businessSchema),
    defaultValues,
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
      reset(values);
    } catch (error) {
      setFormError(applyApiErrors(error, setError, FIELDS));
    }
  });

  const text = (name: (typeof FIELDS)[number], props: ComponentProps<typeof Input> = {}) => (
    <Input
      id={name}
      disabled={readOnly}
      {...fieldAria(name, errors[name]?.message)}
      {...props}
      {...register(name)}
    />
  );

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormAlert message={formError} />

      <FormField id="name" label="Business name" required error={errors.name?.message}>
        {text("name", { autoFocus: compact, autoComplete: "organization" })}
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="business_type"
          label="Type of business"
          error={errors.business_type?.message}
        >
          <Controller
            control={control}
            name="business_type"
            render={({ field }) => (
              <Select
                value={field.value || undefined}
                onValueChange={field.onChange}
                disabled={readOnly}
              >
                <SelectTrigger id="business_type" className="w-full">
                  <SelectValue placeholder="Choose one" />
                </SelectTrigger>
                <SelectContent>
                  {BUSINESS_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        <FormField id="phone" label="Business phone" error={errors.phone?.message}>
          {text("phone", {
            type: "tel",
            inputMode: "tel",
            autoComplete: "tel",
            placeholder: "+91 98765 43210",
          })}
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="city" label="City" error={errors.city?.message}>
          {text("city", { autoComplete: "address-level2" })}
        </FormField>
        <FormField id="state" label="State" error={errors.state?.message}>
          <Controller
            control={control}
            name="state"
            render={({ field }) => (
              <Select
                value={field.value || undefined}
                onValueChange={field.onChange}
                disabled={readOnly}
              >
                <SelectTrigger id="state" className="w-full">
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

      {compact ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="email" label="Business email" error={errors.email?.message}>
              {text("email", { type: "email", inputMode: "email" })}
            </FormField>
            <FormField
              id="gstin"
              label="GSTIN"
              error={errors.gstin?.message}
              hint="Optional. 15 characters, e.g. 27AAPFU0939F1ZV"
            >
              {text("gstin", { className: "uppercase", autoCapitalize: "characters" })}
            </FormField>
          </div>
          <FormField id="address" label="Address" error={errors.address?.message}>
            <Textarea
              id="address"
              rows={3}
              disabled={readOnly}
              autoComplete="street-address"
              {...fieldAria("address", errors.address?.message)}
              {...register("address")}
            />
          </FormField>
        </>
      )}

      {readOnly ? null : (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {secondaryAction}
          <Button type="submit" disabled={isSubmitting || (!compact && !isDirty)}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}
