"use client";

import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth/session-provider";
import { BusinessForm } from "@/features/organization/components/business-form";
import type { BusinessValues } from "@/features/organization/schemas";
import { useApiResource } from "@/hooks/use-api-resource";
import { organizationService } from "@/services/organization-service";
import type { Organization } from "@/types/auth";

function toFormValues(org: Organization): BusinessValues {
  return {
    name: org.name,
    business_type: org.business_type ?? "",
    phone: org.phone ?? "",
    email: org.email ?? "",
    address: org.address ?? "",
    city: org.city ?? "",
    state: org.state ?? "",
    gstin: org.gstin ?? "",
  };
}

export function BusinessSettings() {
  const { can, reload: reloadSession } = useSession();
  const { data, error, loading, reload } = useApiResource(organizationService.getCurrent);
  const editable = can("organization:update");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Business details</CardTitle>
        <CardDescription>
          {editable ? "Shown on invoices and reports." : "Only an owner can change these details."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState onRetry={reload} />
        ) : loading || !data ? (
          <div className="grid gap-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : (
          <BusinessForm
            key={data.id}
            defaultValues={toFormValues(data)}
            readOnly={!editable}
            submitLabel="Save changes"
            onSubmit={async (values) => {
              const updated = await organizationService.updateCurrent(values);
              toast.success("Business details saved");
              if (updated.name !== data.name) await reloadSession();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
