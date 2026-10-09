"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/features/sales/constants";
import { applyApiErrors } from "@/lib/form-errors";
import { expenseService } from "@/services/expense-service";
import type { Expense, ExpenseCategory } from "@/types/expense";
import type { PaymentMethod } from "@/types/sale";
import { todayDateOnly } from "@/utils/format";
import { parseScaled } from "@/utils/money";

const schema = z
  .object({
    expense_date: z
      .string()
      .min(1, "Pick a date")
      .refine((v) => v <= todayDateOnly(), "Can't be in the future"),
    category_id: z.string().min(1, "Choose a category"),
    amount: z
      .string()
      .trim()
      .refine((v) => (parseScaled(v, 2) ?? 0n) > 0n, "Enter an amount (up to 2 decimals)"),
    gst_amount: z
      .string()
      .trim()
      .refine((v) => v === "" || parseScaled(v, 2) !== null, "Up to 2 decimals"),
    payment_method: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]),
    payee: z.string().trim().max(120),
    reference: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  })
  .refine((v) => (parseScaled(v.gst_amount || "0", 2) ?? 0n) <= (parseScaled(v.amount, 2) ?? 0n), {
    path: ["gst_amount"],
    message: "GST can't be more than the amount",
  });

type Values = z.infer<typeof schema>;
const FIELDS = [
  "expense_date",
  "category_id",
  "amount",
  "gst_amount",
  "payment_method",
  "payee",
  "reference",
  "notes",
] as const;

function toValues(expense?: Expense): Values {
  return expense
    ? {
        expense_date: expense.expense_date,
        category_id: expense.category.id,
        amount: expense.amount,
        gst_amount: Number(expense.gst_amount) ? expense.gst_amount : "",
        payment_method: expense.payment_method,
        payee: expense.payee ?? "",
        reference: expense.reference ?? "",
        notes: expense.notes ?? "",
      }
    : {
        expense_date: todayDateOnly(),
        category_id: "",
        amount: "",
        gst_amount: "",
        payment_method: "CASH",
        payee: "",
        reference: "",
        notes: "",
      };
}

interface ExpenseFormDialogProps {
  trigger: ReactNode;
  categories: ExpenseCategory[];
  expense?: Expense;
  onSaved: () => void;
}

export function ExpenseFormDialog({
  trigger,
  categories,
  expense,
  onSaved,
}: ExpenseFormDialogProps) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(expense) });

  // An archived category stays selectable only on the expense that already uses it.
  const choices = categories.filter((c) => !c.is_archived || c.id === expense?.category.id);
  if (expense && !choices.some((c) => c.id === expense.category.id)) choices.push(expense.category);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const input = { ...values, gst_amount: values.gst_amount || "0" };
      if (expense) await expenseService.update(expense.id, input);
      else await expenseService.create(input);
      toast.success(expense ? "Expense updated" : "Expense added");
      setOpen(false);
      onSaved();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, FIELDS));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reset(toValues(expense));
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{expense ? "Edit expense" : "Add an expense"}</DialogTitle>
            <DialogDescription>Record money the business spent.</DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />

          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="expense-amount"
              label="Amount paid (₹)"
              required
              error={errors.amount?.message}
            >
              <Input
                id="expense-amount"
                inputMode="decimal"
                autoFocus
                className="tabular-nums"
                {...fieldAria("expense-amount", errors.amount?.message)}
                {...register("amount")}
              />
            </FormField>
            <FormField id="expense-date" label="Date" required error={errors.expense_date?.message}>
              <Input
                id="expense-date"
                type="date"
                {...fieldAria("expense-date", errors.expense_date?.message)}
                {...register("expense_date")}
              />
            </FormField>
          </div>

          <FormField
            id="expense-category"
            label="Category"
            required
            error={errors.category_id?.message}
          >
            <Controller
              control={control}
              name="category_id"
              render={({ field }) => (
                <Select value={field.value || undefined} onValueChange={field.onChange}>
                  <SelectTrigger
                    id="expense-category"
                    className="w-full"
                    aria-invalid={Boolean(errors.category_id) || undefined}
                  >
                    <SelectValue placeholder="Choose a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.is_archived ? " (archived)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-4">
            <FormField id="expense-payee" label="Paid to" error={errors.payee?.message}>
              <Input
                id="expense-payee"
                placeholder="e.g. Landlord, MSEDCL"
                {...register("payee")}
              />
            </FormField>
            <FormField id="expense-method" label="Paid by">
              <Controller
                control={control}
                name="payment_method"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="expense-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {PAYMENT_METHOD_LABEL[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="expense-gst"
              label="GST included (₹)"
              error={errors.gst_amount?.message}
              hint="Optional, from the bill"
            >
              <Input
                id="expense-gst"
                inputMode="decimal"
                placeholder="0"
                className="tabular-nums"
                {...fieldAria("expense-gst", errors.gst_amount?.message, "Optional, from the bill")}
                {...register("gst_amount")}
              />
            </FormField>
            <FormField id="expense-reference" label="Bill / reference no.">
              <Input id="expense-reference" placeholder="Optional" {...register("reference")} />
            </FormField>
          </div>

          <FormField id="expense-notes" label="Notes">
            <Input id="expense-notes" placeholder="Optional" {...register("notes")} />
          </FormField>

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {expense ? "Save changes" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
