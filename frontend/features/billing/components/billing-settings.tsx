"use client";

import { Check, Download, FlaskConical, Loader2, Minus, ReceiptText } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import {
  ALL_FEATURES,
  CYCLE_LABEL,
  FEATURE_LABEL,
  limitText,
  quoteAction,
  rupees,
  statusSentence,
  yearlySaving,
} from "@/features/billing/plan-info";
import { usePlanCheckout, type CheckoutStage } from "@/features/billing/use-plan-checkout";
import { cn } from "@/lib/utils";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { billingService } from "@/services/billing-service";
import { saveFile } from "@/services/document-service";
import type {
  BillingCycle,
  BillingPayment,
  BillingSummary,
  Plan,
  PlanUsage,
  Quote,
} from "@/types/billing";
import { formatDate } from "@/utils/format";

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  TRIALING: { label: "Free trial", className: "bg-brand-tint text-brand-navy" },
  ACTIVE: { label: "Active", className: "bg-success/15 text-success" },
  PAST_DUE: { label: "Ended, renew soon", className: "bg-warning/20 text-warning-foreground" },
};

/** Settings → Plan & billing (owners). */
export function BillingSettings() {
  const summary = useApiResource(billingService.summary);
  const payments = useApiResource(billingService.payments);
  const { reload: reloadSession } = useSession();
  const reloadSummary = summary.reload;
  const reloadPayments = payments.reload;

  const onPaid = useCallback(() => {
    reloadSummary();
    reloadPayments();
    void reloadSession();
  }, [reloadSummary, reloadPayments, reloadSession]);
  const checkout = usePlanCheckout(onPaid);

  if (summary.error) return <ErrorState onRetry={summary.reload} />;
  if (!summary.data) return <Skeleton className="h-[32rem]" />;
  const data = summary.data;

  return (
    <div className="space-y-6">
      {data.payment_mode === "fake" ? (
        <div
          role="status"
          className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden />
          <p>
            <strong>Test mode.</strong> Payments are simulated on this installation. No money moves
            and invoices are marked as test payments.
          </p>
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <CurrentPlanCard data={data} />
        <UsageCard usage={data.usage} />
      </div>
      <PlansCard
        data={data}
        stage={checkout.stage}
        error={checkout.error}
        onChoose={checkout.start}
      />
      <HistoryCard
        payments={payments.data}
        error={payments.error}
        onRetry={payments.reload}
        supportEmail={data.support_email}
      />
      <TestPaymentDialog
        checkout={checkout.testCheckout}
        busy={checkout.stage === "confirming"}
        onPay={() => void checkout.completeTest()}
        onDecline={() => void checkout.failTest()}
        onCancel={checkout.cancelTest}
      />
    </div>
  );
}

function CurrentPlanCard({ data }: { data: BillingSummary }) {
  const sub = data.subscription;
  const badge = STATUS_BADGE[sub.status];
  return (
    <Card>
      <CardHeader>
        <CardDescription>Your plan</CardDescription>
        <CardTitle className="flex flex-wrap items-center gap-2 text-2xl text-brand-navy">
          {sub.plan.name}
          {sub.cycle ? (
            <span className="text-sm font-normal text-muted-foreground">
              ({CYCLE_LABEL[sub.cycle]})
            </span>
          ) : null}
          {badge ? <Badge className={badge.className}>{badge.label}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>{statusSentence(sub, sub.plan.name)}</p>
        {sub.queued.map((q) => (
          <p key={`${q.period_start}`} className="rounded-md bg-muted px-3 py-2">
            Already paid: <strong>{q.plan_name}</strong> ({CYCLE_LABEL[q.cycle]}) from{" "}
            {formatDate(q.period_start)} to {formatDate(q.period_end)}.
          </p>
        ))}
        {sub.status !== "TRIALING" && sub.plan.is_free ? null : (
          <p className="text-muted-foreground">
            If a trial or paid period ends without renewal, the business moves to the free Starter
            plan. Your data is never deleted.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const share = limit ? Math.min(used / limit, 1) : 0;
  const tone = !limit
    ? "bg-brand-blue"
    : share >= 1
      ? "bg-destructive"
      : share >= 0.8
        ? "bg-warning"
        : "bg-brand-blue";
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="font-medium tabular-nums">
          {used.toLocaleString("en-IN")}{" "}
          {limit === null ? "(no limit)" : `of ${limit.toLocaleString("en-IN")}`}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit ?? used}
        aria-valuenow={used}
      >
        <div
          className={cn("h-full rounded-full", tone)}
          style={{ width: `${limit ? share * 100 : 4}%` }}
        />
      </div>
    </div>
  );
}

function UsageCard({ usage }: { usage: PlanUsage }) {
  const seats = usage.members + usage.pending_invitations;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">This month&apos;s usage</CardTitle>
        <CardDescription>
          Limits stop new additions only. Nothing you&apos;ve recorded is ever hidden.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Meter label="Team members (incl. invitations)" used={seats} limit={usage.max_members} />
        <Meter
          label="Sales recorded this month"
          used={usage.sales_this_month}
          limit={usage.max_sales_per_month}
        />
        <p className="text-xs text-muted-foreground">
          The monthly sales count starts again on the 1st.
        </p>
      </CardContent>
    </Card>
  );
}

function PlansCard({
  data,
  stage,
  error,
  onChoose,
}: {
  data: BillingSummary;
  stage: CheckoutStage;
  error: string | null;
  onChoose: (plan: string, cycle: BillingCycle, description: string) => Promise<void>;
}) {
  const [cycle, setCycle] = useState<BillingCycle>(data.subscription.cycle ?? "MONTHLY");
  const [pending, setPending] = useState<{ plan: Plan; quote: Quote } | null>(null);
  const busy = stage !== "idle";

  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-brand-navy">Plans</CardTitle>
          <CardDescription>
            Pay for a month or a year at a time by UPI, card or net banking. Nothing renews or is
            charged automatically.{data.gst_invoices ? " Prices include GST." : ""}
          </CardDescription>
        </div>
        <Tabs value={cycle} onValueChange={(v) => setCycle(v as BillingCycle)}>
          <TabsList>
            <TabsTrigger value="MONTHLY">Monthly</TabsTrigger>
            <TabsTrigger value="YEARLY">Yearly</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormAlert message={error} />
        {stage !== "idle" ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {stage === "starting"
              ? "Preparing your payment…"
              : stage === "paying"
                ? "Complete the payment in the payment window."
                : "Confirming your payment with Razorpay…"}
          </p>
        ) : null}
        {data.payment_mode === "disabled" ? (
          <FormAlert
            message={`Online payment isn't available right now.${data.support_email ? ` Write to ${data.support_email} to pay by bank transfer.` : " Contact PaviqBiz support to pay by bank transfer."}`}
          />
        ) : null}
        <div className="grid gap-4 md:grid-cols-3">
          {data.plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              cycle={cycle}
              data={data}
              disabled={busy || data.payment_mode === "disabled"}
              onSelect={(quote) => setPending({ plan, quote })}
            />
          ))}
        </div>
      </CardContent>
      <ConfirmPayment
        testMode={data.payment_mode === "fake"}
        pending={pending}
        onCancel={() => setPending(null)}
        onPay={() => {
          if (!pending) return;
          const { plan, quote } = pending;
          setPending(null);
          void onChoose(plan.code, quote.cycle, `${plan.name} plan (${CYCLE_LABEL[quote.cycle]})`);
        }}
      />
    </Card>
  );
}

function PlanCard({
  plan,
  cycle,
  data,
  disabled,
  onSelect,
}: {
  plan: Plan;
  cycle: BillingCycle;
  data: BillingSummary;
  disabled: boolean;
  onSelect: (quote: Quote) => void;
}) {
  const current = data.subscription.plan.code === plan.code;
  const quote = data.quotes.find((q) => q.plan_code === plan.code && q.cycle === cycle);
  const price = cycle === "YEARLY" ? plan.price_yearly : plan.price_monthly;
  const saving = cycle === "YEARLY" ? yearlySaving(plan) : null;
  const action = quote
    ? quoteAction(quote, plan, data.subscription.plan.code, data.subscription.status)
    : null;

  return (
    <div
      className={cn(
        "flex flex-col rounded-xl border p-4",
        current ? "border-brand-blue ring-1 ring-brand-blue" : "border-border",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-brand-navy">{plan.name}</h3>
        {current ? (
          <Badge variant="outline">Current</Badge>
        ) : saving ? (
          <Badge className="bg-success/15 text-success">{saving}</Badge>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
      <p className="mt-3 text-2xl font-bold text-brand-navy">
        {plan.is_free ? "Free" : rupees(price)}
        {plan.is_free ? null : (
          <span className="text-sm font-normal text-muted-foreground">
            /{cycle === "YEARLY" ? "year" : "month"}
          </span>
        )}
      </p>
      <ul className="mt-3 flex-1 space-y-1.5 text-sm">
        <li className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          {limitText(plan.max_members, "team members")}
        </li>
        <li className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          {limitText(plan.max_sales_per_month, "sales a month")}
        </li>
        <li className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          Customers, sales, invoices, payments, stock, expenses and reports
        </li>
        {ALL_FEATURES.map((feature) => {
          const included = plan.features.includes(feature);
          return (
            <li key={feature} className={cn("flex gap-2", !included && "text-muted-foreground")}>
              {included ? (
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              ) : (
                <Minus className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              <span>
                {FEATURE_LABEL[feature]}
                <span className="sr-only">{included ? " (included)" : " (not included)"}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 space-y-1.5">
        {plan.is_free ? (
          <p className="text-xs text-muted-foreground">
            {current
              ? "You're on the free plan."
              : "Businesses move here automatically when a paid plan or trial ends."}
          </p>
        ) : quote && action ? (
          <>
            <Button
              className="w-full"
              variant={current ? "default" : "outline"}
              disabled={disabled || Boolean(quote.blocked_reason)}
              onClick={() => onSelect(quote)}
            >
              {action.label}
            </Button>
            {action.note ? <p className="text-xs text-muted-foreground">{action.note}</p> : null}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Not offered with {CYCLE_LABEL[cycle]} billing.
          </p>
        )}
      </div>
    </div>
  );
}

function ConfirmPayment({
  testMode,
  pending,
  onCancel,
  onPay,
}: {
  testMode: boolean;
  pending: { plan: Plan; quote: Quote } | null;
  onCancel: () => void;
  onPay: () => void;
}) {
  const quote = pending?.quote;
  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent>
        {pending && quote ? (
          <>
            <DialogHeader>
              <DialogTitle>Pay for {pending.plan.name}?</DialogTitle>
              <DialogDescription>
                {pending.plan.name} plan, {CYCLE_LABEL[quote.cycle]} billing.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
              <dt>Plan price</dt>
              <dd className="text-right tabular-nums">{rupees(quote.list_price)}</dd>
              {Number(quote.credit) > 0 ? (
                <>
                  <dt>Credit for unused days</dt>
                  <dd className="text-right tabular-nums">−{rupees(quote.credit)}</dd>
                </>
              ) : null}
              <dt className="font-semibold">To pay now</dt>
              <dd className="text-right font-semibold tabular-nums">{rupees(quote.amount)}</dd>
              <dt>Starts</dt>
              <dd className="text-right">
                {quote.starts === "now" ? "Today" : formatDate(quote.starts_on)}
              </dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              {testMode ? "Test mode: no money moves. " : "You'll pay securely through Razorpay. "}
              This is a one-time payment for one {quote.cycle === "YEARLY" ? "year" : "month"};
              nothing is charged automatically later.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={onCancel}>
                Cancel
              </Button>
              <Button onClick={onPay}>Pay {rupees(quote.amount)}</Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TestPaymentDialog({
  checkout,
  busy,
  onPay,
  onDecline,
  onCancel,
}: {
  checkout: ReturnType<typeof usePlanCheckout>["testCheckout"];
  busy: boolean;
  onPay: () => void;
  onDecline: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={Boolean(checkout)} onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Test payment</DialogTitle>
          <DialogDescription>
            This installation uses test mode instead of Razorpay. Choose what should happen: no
            money moves either way.
          </DialogDescription>
        </DialogHeader>
        {checkout ? (
          <p className="text-sm">
            {checkout.plan_name} plan ({CYCLE_LABEL[checkout.cycle]}):{" "}
            <strong>{rupees(checkout.amount)}</strong>
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onDecline} disabled={busy}>
            Decline payment
          </Button>
          <Button onClick={onPay} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            Complete test payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryCard({
  payments,
  error,
  onRetry,
  supportEmail,
}: {
  payments: BillingPayment[] | undefined;
  error: unknown;
  onRetry: () => void;
  supportEmail: string | null;
}) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const download = async (payment: BillingPayment) => {
    setDownloading(payment.id);
    try {
      saveFile(await billingService.invoice(payment));
    } catch (e) {
      toast.error(
        e instanceof ApiError ? e.message : "Couldn't download the invoice. Please try again.",
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Billing history</CardTitle>
        <CardDescription>
          Invoices for what you&apos;ve paid PaviqBiz.
          {supportEmail ? ` Questions about a bill? Write to ${supportEmail}.` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState onRetry={onRetry} />
        ) : !payments ? (
          <Skeleton className="h-24" />
        ) : payments.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No payments yet"
            description="Invoices appear here after your first payment."
          />
        ) : (
          <ul className="divide-y">
            {payments.map((p) => (
              <li
                key={p.id}
                className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center"
              >
                <div className="flex-1">
                  <p className="font-medium">
                    {p.plan_name} ({CYCLE_LABEL[p.cycle]}) · {rupees(p.amount)}
                    {p.provider === "MANUAL" && Number(p.amount) === 0 ? " · complimentary" : ""}
                  </p>
                  <p className="text-muted-foreground">
                    {p.status === "PAID"
                      ? `Paid ${formatDate(p.paid_at)} · ${formatDate(p.period_start)} to ${formatDate(p.period_end)}${p.invoice_number ? ` · ${p.invoice_number}` : ""}`
                      : `Not completed on ${formatDate(p.created_at)}${p.failure_reason ? `: ${p.failure_reason}` : ""}`}
                  </p>
                </div>
                {p.status === "PAID" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void download(p)}
                    disabled={downloading === p.id}
                  >
                    {downloading === p.id ? <Loader2 className="animate-spin" /> : <Download />}
                    {p.invoice_number ? "Invoice" : "Receipt"}
                  </Button>
                ) : (
                  <Badge
                    variant="outline"
                    className="self-start text-muted-foreground sm:self-center"
                  >
                    Not paid
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
