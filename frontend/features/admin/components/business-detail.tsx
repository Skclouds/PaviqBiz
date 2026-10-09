"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField } from "@/components/forms/form-field";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useAdmin } from "@/features/admin/admin-session";
import { AuditList } from "@/features/admin/components/audit-view";
import { STATUS_CLASS, STATUS_LABEL } from "@/features/admin/labels";
import { CYCLE_LABEL, rupees, statusSentence } from "@/features/billing/plan-info";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { adminService } from "@/services/admin-service";
import type { BusinessDetail } from "@/types/admin";
import type { BillingCycle } from "@/types/billing";
import { formatDate } from "@/utils/format";

type Action = "trial" | "payment" | "suspend" | "unsuspend" | null;

function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return "Couldn't save. Please try again.";
  const details = Array.isArray(error.details)
    ? (error.details as { field: string; message: string }[])
    : [];
  return details.length ? details.map((d) => `${d.field}: ${d.message}`).join(" ") : error.message;
}

export function BusinessDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAdmin();
  const fetchBusiness = useCallback(
    (signal: AbortSignal) => adminService.business(id, signal),
    [id],
  );
  const business = useApiResource(fetchBusiness);
  const fetchAudit = useCallback((signal: AbortSignal) => adminService.audit(id, signal), [id]);
  const audit = useApiResource(fetchAudit);
  const [override, setOverride] = useState<BusinessDetail | null>(null);
  const [action, setAction] = useState<Action>(null);
  const data = override ?? business.data;

  if (business.error) {
    return (
      <ErrorState
        message={business.error instanceof ApiError ? business.error.message : undefined}
        onRetry={business.reload}
      />
    );
  }
  if (!data) return <Skeleton className="h-96" />;
  const sub = data.subscription;
  const done = (updated: BusinessDetail) => {
    setOverride(updated);
    setAction(null);
    audit.reload();
  };
  const canManage = can("platform:subscriptions:manage");
  const canSuspend = can("platform:businesses:suspend");

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/admin">
          <ArrowLeft /> All businesses
        </Link>
      </Button>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-brand-navy">{data.name}</h1>
        <Badge className={STATUS_CLASS[sub.status]}>{STATUS_LABEL[sub.status]}</Badge>
        {data.suspended_at ? <Badge variant="destructive">Suspended</Badge> : null}
      </div>
      {data.suspended_at ? (
        <FormAlert
          message={`Suspended on ${formatDate(data.suspended_at)}: ${data.suspension_reason ?? "no reason given"}. Members can't use the business until this is lifted.`}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-brand-navy">Business</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <Row label="Type">{data.business_type ?? "—"}</Row>
            <Row label="Place">{[data.city, data.state].filter(Boolean).join(", ") || "—"}</Row>
            <Row label="GSTIN">{data.gstin ?? "—"}</Row>
            <Row label="Phone">{data.phone ?? "—"}</Row>
            <Row label="Email">{data.email ?? "—"}</Row>
            <Row label="Joined">{formatDate(data.created_at)}</Row>
            <div className="pt-2">
              <p className="text-xs font-medium text-muted-foreground">Owners</p>
              {data.owners.map((o) => (
                <p key={o.email}>
                  {o.full_name} · {o.email}
                  {o.email_verified ? "" : " (email not confirmed)"}
                </p>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-brand-navy">
              {sub.plan.name}
              {sub.cycle ? ` (${CYCLE_LABEL[sub.cycle]})` : ""}
            </CardTitle>
            <CardDescription>{statusSentence(sub, sub.plan.name)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {sub.queued.map((q) => (
              <p key={`${q.period_start}`}>
                Queued: {q.plan_name} from {formatDate(q.period_start)} to{" "}
                {formatDate(q.period_end)}
              </p>
            ))}
            <Row label="Team">
              {data.usage.members} member{data.usage.members === 1 ? "" : "s"} +{" "}
              {data.usage.pending_invitations} invited / {data.usage.max_members ?? "no limit"}
            </Row>
            <Row label="Sales this month">
              {data.usage.sales_this_month} / {data.usage.max_sales_per_month ?? "no limit"}
            </Row>
            <Row label="Paid in total">{rupees(data.total_paid)}</Row>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-brand-navy">Actions</CardTitle>
            <CardDescription>
              {canManage || canSuspend
                ? "Each action needs a note and is recorded, and the owner sees it in their activity log."
                : "Your support role can view this business but not change it."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {canManage ? (
              <>
                <Button
                  variant="outline"
                  disabled={sub.status !== "TRIALING"}
                  onClick={() => setAction("trial")}
                >
                  Extend trial
                </Button>
                <Button variant="outline" onClick={() => setAction("payment")}>
                  Record payment or free period
                </Button>
              </>
            ) : null}
            {canSuspend ? (
              data.suspended_at ? (
                <Button variant="outline" onClick={() => setAction("unsuspend")}>
                  Lift suspension
                </Button>
              ) : (
                <Button variant="destructive" onClick={() => setAction("suspend")}>
                  Suspend business
                </Button>
              )
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">Billing records</CardTitle>
        </CardHeader>
        <CardContent>
          {data.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {data.payments.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between">
                  <span>
                    {p.plan_name} ({CYCLE_LABEL[p.cycle]}) · {rupees(p.amount)} · {p.provider}
                    {p.reference ? ` · ref. ${p.reference}` : ""}
                  </span>
                  <span className="text-muted-foreground">
                    {p.status === "PAID"
                      ? `${p.invoice_number ?? "no invoice"} · ${formatDate(p.period_start)} to ${formatDate(p.period_end)}`
                      : `Failed ${formatDate(p.created_at)}${p.failure_reason ? `: ${p.failure_reason}` : ""}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">Staff actions on this business</CardTitle>
        </CardHeader>
        <CardContent>
          <AuditList entries={audit.data} error={audit.error} onRetry={audit.reload} compact />
        </CardContent>
      </Card>

      <TrialDialog
        open={action === "trial"}
        id={data.id}
        onClose={() => setAction(null)}
        onDone={done}
      />
      <PaymentDialog
        open={action === "payment"}
        id={data.id}
        onClose={() => setAction(null)}
        onDone={done}
      />
      <ReasonDialog
        open={action === "suspend" || action === "unsuspend"}
        title={
          action === "suspend" ? `Suspend ${data.name}?` : `Lift the suspension of ${data.name}?`
        }
        description={
          action === "suspend"
            ? "Nobody in this business will be able to use PaviqBiz until you lift it. Their data is kept. The reason is shown to them."
            : "Members can use the business again straight away."
        }
        label={action === "suspend" ? "Reason (shown to the business)" : "Note"}
        confirm={action === "suspend" ? "Suspend" : "Lift suspension"}
        destructive={action === "suspend"}
        onClose={() => setAction(null)}
        onSubmit={(text) =>
          action === "suspend"
            ? adminService.suspend(data.id, text)
            : adminService.unsuspend(data.id, text)
        }
        onDone={done}
      />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </p>
  );
}

function useSubmit(onDone: (b: BusinessDetail) => void, message: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (run: () => Promise<BusinessDetail>) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await run());
      toast.success(message);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit, setError };
}

function TrialDialog(props: {
  open: boolean;
  id: string;
  onClose: () => void;
  onDone: (b: BusinessDetail) => void;
}) {
  const [days, setDays] = useState("7");
  const [note, setNote] = useState("");
  const { busy, error, submit } = useSubmit(props.onDone, "Trial extended");
  return (
    <Dialog open={props.open} onOpenChange={(o) => (o ? null : props.onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Extend trial</DialogTitle>
          <DialogDescription>
            Adds days to the current trial (up to 60 at a time).
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <FormField id="trial-days" label="Extra days">
          <Input
            id="trial-days"
            type="number"
            min={1}
            max={60}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </FormField>
        <FormField id="trial-note" label="Why (for the audit log)">
          <Textarea
            id="trial-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || note.trim().length < 3}
            onClick={() =>
              void submit(() => adminService.extendTrial(props.id, Number(days), note.trim()))
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : null} Extend trial
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog(props: {
  open: boolean;
  id: string;
  onClose: () => void;
  onDone: (b: BusinessDetail) => void;
}) {
  const plans = useApiResource(adminService.plans);
  const [plan, setPlan] = useState("GROWTH");
  const [cycle, setCycle] = useState<BillingCycle>("MONTHLY");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const { busy, error, submit } = useSubmit(props.onDone, "Payment recorded");
  const paid = (plans.data ?? []).filter((p) => !p.is_free);
  return (
    <Dialog open={props.open} onOpenChange={(o) => (o ? null : props.onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a payment</DialogTitle>
          <DialogDescription>
            For a bank transfer received outside Razorpay, or enter 0 for a complimentary period (no
            invoice is issued for ₹0). The same plan follows the current period; a different plan
            starts today.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="pay-plan" label="Plan">
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger id="pay-plan" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {paid.map((p) => (
                  <SelectItem key={p.code} value={p.code}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="pay-cycle" label="Period">
            <Select value={cycle} onValueChange={(v) => setCycle(v as BillingCycle)}>
              <SelectTrigger id="pay-cycle" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MONTHLY">1 month</SelectItem>
                <SelectItem value="YEARLY">1 year</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="pay-amount" label="Amount received (₹, incl. GST)">
            <Input
              id="pay-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0 for complimentary"
            />
          </FormField>
          <FormField id="pay-ref" label="Bank reference (optional)">
            <Input
              id="pay-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={100}
            />
          </FormField>
        </div>
        <FormField id="pay-note" label="Note (for the audit log)">
          <Textarea
            id="pay-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || amount.trim() === "" || note.trim().length < 3}
            onClick={() =>
              void submit(() =>
                adminService.recordPayment(props.id, {
                  plan_code: plan,
                  cycle,
                  amount: amount.trim(),
                  reference: reference.trim() || undefined,
                  note: note.trim(),
                }),
              )
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : null} Record
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog(props: {
  open: boolean;
  title: string;
  description: string;
  label: string;
  confirm: string;
  destructive: boolean;
  onClose: () => void;
  onSubmit: (text: string) => Promise<BusinessDetail>;
  onDone: (b: BusinessDetail) => void;
}) {
  const [text, setText] = useState("");
  const { busy, error, submit } = useSubmit((b) => {
    setText("");
    props.onDone(b);
  }, "Saved");
  return (
    <Dialog open={props.open} onOpenChange={(o) => (o ? null : props.onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <FormField id="reason-text" label={props.label}>
          <Textarea
            id="reason-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            variant={props.destructive ? "destructive" : "default"}
            disabled={busy || text.trim().length < 3}
            onClick={() => void submit(() => props.onSubmit(text.trim()))}
          >
            {busy ? <Loader2 className="animate-spin" /> : null} {props.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
