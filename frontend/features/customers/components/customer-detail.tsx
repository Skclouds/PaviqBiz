"use client";

import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  History,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity, formatActivityTime } from "@/features/activity/describe";
import { useSession } from "@/features/auth/session-provider";
import { CustomerCollectionsCard } from "@/features/collections/components/customer-collections-card";
import { CustomerMessagingCard } from "@/features/messaging/components/customer-messaging-card";
import { CustomerFormDialog } from "@/features/customers/components/customer-form-dialog";
import { CustomerSalesPanel } from "@/features/sales/components/customer-sales-panel";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import type { Customer } from "@/types/customer";
import { formatDate } from "@/utils/format";
import { formatPhone, telHref, whatsappHref } from "@/utils/phone";

export function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();

  const fetchCustomer = useCallback((signal: AbortSignal) => customerService.get(id, signal), [id]);
  const fetchActivity = useCallback(
    (signal: AbortSignal) => customerService.activity(id, signal),
    [id],
  );
  const customerResource = useApiResource(fetchCustomer);
  const activity = useApiResource(fetchActivity);
  // Local copy so edits/archives show instantly without a refetch.
  const [override, setOverride] = useState<Customer | null>(null);
  const customer = override?.id === id ? override : customerResource.data;

  const onChanged = (updated: Customer) => {
    setOverride(updated);
    activity.reload();
  };

  if (customerResource.error) {
    const notFound =
      customerResource.error instanceof ApiError && customerResource.error.status === 404;
    return (
      <div className="space-y-4">
        <BackLink />
        {notFound ? (
          <EmptyState
            title="Customer not found"
            description="It may have been removed, or the link is wrong."
          />
        ) : (
          <ErrorState onRetry={customerResource.reload} />
        )}
      </div>
    );
  }
  if (!customer) return <CustomerDetailSkeleton />;

  const whatsapp = customer.phone ? whatsappHref(customer.phone) : null;

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
              {customer.name}
            </h1>
            {customer.is_archived ? <Badge variant="outline">Archived</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Customer since {formatDate(customer.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("assistant:use") ? (
            <Button asChild variant="outline">
              <Link
                href={`/assistant?q=${encodeURIComponent(
                  `Summarise ${customer.name}'s account: what they owe, anything overdue, and any promise to pay.`,
                )}`}
              >
                <Sparkles /> Ask the assistant
              </Link>
            </Button>
          ) : null}
          {can("customers:update") ? (
            <CustomerFormDialog
              customer={customer}
              onSaved={onChanged}
              trigger={
                <Button variant="outline">
                  <Pencil /> Edit
                </Button>
              }
            />
          ) : null}
          {can("customers:delete") ? (
            <ArchiveButton customer={customer} onChanged={onChanged} />
          ) : null}
        </div>
      </div>

      {customer.phone || customer.email ? (
        <div className="grid grid-cols-3 gap-2 sm:flex">
          {customer.phone ? (
            <Button asChild variant="secondary">
              <a href={telHref(customer.phone)}>
                <Phone /> Call
              </a>
            </Button>
          ) : null}
          {whatsapp ? (
            <Button asChild variant="secondary">
              <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                <MessageCircle /> WhatsApp
              </a>
            </Button>
          ) : null}
          {customer.email ? (
            <Button asChild variant="secondary">
              <a href={`mailto:${customer.email}`}>
                <Mail /> Email
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-brand-navy">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Detail label="Phone" value={formatPhone(customer.phone)} />
              <Detail label="Email" value={customer.email} />
              <Detail
                label="Address"
                value={[customer.address, customer.city, customer.state].filter(Boolean).join(", ")}
              />
              <Detail label="GSTIN" value={customer.gstin} />
            </dl>
            {customer.notes ? (
              <div className="mt-4 rounded-lg bg-brand-tint p-3 text-sm whitespace-pre-line text-brand-navy">
                {customer.notes}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:col-span-2">
          {can("collections:view") ? <CustomerCollectionsCard customer={customer} /> : null}
          <CustomerSalesPanel customerId={customer.id} archived={customer.is_archived} />
          <CustomerMessagingCard customer={customer} />

          <Card>
            <CardHeader>
              <CardTitle className="text-brand-navy">Activity</CardTitle>
            </CardHeader>
            <CardContent>
              {activity.error ? (
                <ErrorState onRetry={activity.reload} />
              ) : !activity.data ? (
                <Skeleton className="h-16" />
              ) : activity.data.length === 0 ? (
                <EmptyState icon={History} title="No activity yet" />
              ) : (
                <ol className="relative space-y-4 border-l pl-4">
                  {activity.data.map((entry) => (
                    <li key={entry.id} className="text-sm">
                      <span
                        className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-background bg-brand-blue"
                        aria-hidden
                      />
                      <p>{describeActivity(entry)}</p>
                      <time dateTime={entry.created_at} className="text-xs text-muted-foreground">
                        {formatActivityTime(entry.created_at)}
                      </time>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ArchiveButton({
  customer,
  onChanged,
}: {
  customer: Customer;
  onChanged: (customer: Customer) => void;
}) {
  const run = async (action: () => Promise<Customer>, message: string) => {
    try {
      onChanged(await action());
      toast.success(message);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : "Something went wrong. Please try again.",
      );
    }
  };

  if (customer.is_archived) {
    return (
      <Button
        variant="outline"
        onClick={() => void run(() => customerService.restore(customer.id), "Customer restored")}
      >
        <ArchiveRestore /> Restore
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline">
          <Archive /> Archive
        </Button>
      }
      title={`Archive ${customer.name}?`}
      description="They'll be hidden from your customer list. Their history is kept and you can restore them any time."
      confirmLabel="Archive"
      onConfirm={() => run(() => customerService.archive(customer.id), "Customer archived")}
    />
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value || "—"}</dd>
    </div>
  );
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link href="/customers">
        <ArrowLeft /> Customers
      </Link>
    </Button>
  );
}

export function CustomerDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading customer">
      <Skeleton className="h-6 w-24" />
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-48" />
        <Skeleton className="h-48 lg:col-span-2" />
      </div>
    </div>
  );
}
