"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField } from "@/components/forms/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdmin } from "@/features/admin/admin-session";
import { ALL_FEATURES, FEATURE_LABEL, limitText, rupees } from "@/features/billing/plan-info";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { adminService } from "@/services/admin-service";
import type { AdminPlan, PlanUpdateInput } from "@/types/admin";
import type { PlanFeature } from "@/types/billing";

export function PlansView() {
  const plans = useApiResource(adminService.plans);
  const [override, setOverride] = useState<AdminPlan[] | null>(null);
  const data = override ?? plans.data;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand-navy">Plans</h1>
        <p className="text-sm text-muted-foreground">
          Prices include GST. A change applies to payments made from now on; periods already paid
          are not affected. Limits apply to new additions straight away.
        </p>
      </div>
      {plans.error ? (
        <ErrorState onRetry={plans.reload} />
      ) : !data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {data.map((plan) => (
            <PlanEditor
              key={`${plan.id}-${plan.price_monthly}-${plan.price_yearly}`}
              plan={plan}
              onSaved={setOverride}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function limitValue(text: string): number | null {
  return text.trim() === "" ? null : Number(text);
}

function PlanEditor({ plan, onSaved }: { plan: AdminPlan; onSaved: (plans: AdminPlan[]) => void }) {
  const { can } = useAdmin();
  const editable = can("platform:plans:manage");
  const [form, setForm] = useState({
    name: plan.name,
    description: plan.description,
    price_monthly: plan.price_monthly,
    price_yearly: plan.price_yearly,
    max_members: plan.max_members?.toString() ?? "",
    max_sales_per_month: plan.max_sales_per_month?.toString() ?? "",
    max_ai_questions_per_month: plan.max_ai_questions_per_month?.toString() ?? "",
    features: plan.features,
    is_available: plan.is_available,
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    const input: PlanUpdateInput = { note: form.note.trim() };
    if (form.name !== plan.name) input.name = form.name;
    if (form.description !== plan.description) input.description = form.description;
    if (form.price_monthly !== plan.price_monthly) input.price_monthly = form.price_monthly;
    if (form.price_yearly !== plan.price_yearly) input.price_yearly = form.price_yearly;
    if (limitValue(form.max_members) !== plan.max_members)
      input.max_members = limitValue(form.max_members);
    if (limitValue(form.max_sales_per_month) !== plan.max_sales_per_month)
      input.max_sales_per_month = limitValue(form.max_sales_per_month);
    if (limitValue(form.max_ai_questions_per_month) !== plan.max_ai_questions_per_month)
      input.max_ai_questions_per_month = limitValue(form.max_ai_questions_per_month);
    if ([...form.features].sort().join() !== [...plan.features].sort().join())
      input.features = form.features;
    if (form.is_available !== plan.is_available) input.is_available = form.is_available;
    try {
      onSaved(await adminService.updatePlan(plan.id, input));
      set("note", "");
      toast.success(`${form.name} saved`);
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        setError(
          (e.details as { field: string; message: string }[])
            .map((d) => `${d.field}: ${d.message}`)
            .join(" "),
        );
      } else {
        setError(e instanceof ApiError ? e.message : "Couldn't save. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };
  const toggleFeature = (feature: PlanFeature) =>
    set(
      "features",
      form.features.includes(feature)
        ? form.features.filter((f) => f !== feature)
        : [...form.features, feature],
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-brand-navy">
          {plan.name}
          <Badge variant="outline">{plan.code}</Badge>
          {!plan.is_available ? <Badge variant="destructive">Not offered</Badge> : null}
        </CardTitle>
        <CardDescription>
          {plan.businesses} business{plan.businesses === 1 ? "" : "es"} on it now ·{" "}
          {plan.is_free
            ? "Free"
            : `${rupees(plan.price_monthly)}/month, ${rupees(plan.price_yearly)}/year`}{" "}
          · {limitText(plan.max_members, "members")}
        </CardDescription>
      </CardHeader>
      {editable ? (
        <CardContent className="grid gap-3">
          <FormAlert message={error} />
          <FormField id={`${plan.code}-name`} label="Name">
            <Input
              id={`${plan.code}-name`}
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </FormField>
          <FormField id={`${plan.code}-desc`} label="Description">
            <Input
              id={`${plan.code}-desc`}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </FormField>
          {plan.is_free ? null : (
            <div className="grid grid-cols-2 gap-3">
              <FormField id={`${plan.code}-pm`} label="₹ per month">
                <Input
                  id={`${plan.code}-pm`}
                  inputMode="decimal"
                  value={form.price_monthly}
                  onChange={(e) => set("price_monthly", e.target.value)}
                />
              </FormField>
              <FormField id={`${plan.code}-py`} label="₹ per year">
                <Input
                  id={`${plan.code}-py`}
                  inputMode="decimal"
                  value={form.price_yearly}
                  onChange={(e) => set("price_yearly", e.target.value)}
                />
              </FormField>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <FormField id={`${plan.code}-members`} label="Team members" hint="Empty = no limit">
              <Input
                id={`${plan.code}-members`}
                inputMode="numeric"
                value={form.max_members}
                onChange={(e) => set("max_members", e.target.value)}
              />
            </FormField>
            <FormField id={`${plan.code}-sales`} label="Sales a month" hint="Empty = no limit">
              <Input
                id={`${plan.code}-sales`}
                inputMode="numeric"
                value={form.max_sales_per_month}
                onChange={(e) => set("max_sales_per_month", e.target.value)}
              />
            </FormField>
          </div>
          <FormField
            id={`${plan.code}-ai`}
            label="Assistant questions a month"
            hint="Used only when the AI assistant feature is on. Empty = no limit"
          >
            <Input
              id={`${plan.code}-ai`}
              inputMode="numeric"
              value={form.max_ai_questions_per_month}
              onChange={(e) => set("max_ai_questions_per_month", e.target.value)}
            />
          </FormField>
          <fieldset className="space-y-1.5 text-sm">
            <legend className="mb-1 font-medium">Paid features</legend>
            {ALL_FEATURES.map((feature) => (
              <label key={feature} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.features.includes(feature)}
                  onChange={() => toggleFeature(feature)}
                />
                {FEATURE_LABEL[feature]}
              </label>
            ))}
            {plan.is_free ? null : (
              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={form.is_available}
                  onChange={(e) => set("is_available", e.target.checked)}
                />
                Offered to businesses
              </label>
            )}
          </fieldset>
          <FormField id={`${plan.code}-note`} label="Why (for the audit log)">
            <Input
              id={`${plan.code}-note`}
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
              maxLength={300}
            />
          </FormField>
          <Button onClick={() => void save()} disabled={busy || form.note.trim().length < 3}>
            {busy ? <Loader2 className="animate-spin" /> : null} Save {plan.name}
          </Button>
        </CardContent>
      ) : null}
    </Card>
  );
}
