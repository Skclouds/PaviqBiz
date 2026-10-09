"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BusinessForm } from "@/features/organization/components/business-form";
import { useApiResource } from "@/hooks/use-api-resource";
import { authService } from "@/services/auth-service";
import { organizationService } from "@/services/organization-service";

export function OnboardingForm() {
  const router = useRouter();
  // PaviqLabs staff don't need a business of their own to use the admin console (Phase 19).
  const session = useApiResource(authService.me);

  const logout = async () => {
    await authService.logout().catch(() => undefined);
    router.replace("/login");
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl text-brand-navy">Set up your business</CardTitle>
        <CardDescription>
          Just the basics for now — you can add GSTIN and address later in Settings.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <BusinessForm
          compact
          submitLabel="Create business"
          onSubmit={async (values) => {
            const organization = await organizationService.create(values);
            toast.success(`${organization.name} is ready`);
            router.replace("/dashboard");
            router.refresh();
          }}
        />
        {session.data?.platform_role ? (
          <Button variant="outline" asChild>
            <Link href="/admin">Open the PaviqBiz admin console</Link>
          </Button>
        ) : null}
        <Button variant="link" size="sm" className="text-muted-foreground" onClick={logout}>
          Not you? Log out
        </Button>
      </CardContent>
    </Card>
  );
}
