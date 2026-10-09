"use client";

import { Building2, LogOut, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session-provider";
import { useT } from "@/lib/i18n";
import { ApiError } from "@/services/api-client";

/** Shown instead of the app when PaviqBiz has suspended the business (Phase 19). */
export function SuspendedNotice() {
  const { session, organization, switchOrganization, logout } = useSession();
  const { t } = useT();
  const others = session.memberships.filter((m) => m.organization_id !== organization.id);

  const onSwitch = async (organizationId: string) => {
    try {
      await switchOrganization(organizationId);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("account.switchFailed"));
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
        <Logo />
        <div className="flex gap-3">
          <ShieldAlert className="mt-0.5 size-6 shrink-0 text-destructive" aria-hidden />
          <div className="space-y-2 text-sm">
            <h1 className="text-lg font-semibold text-brand-navy">
              {t("plan.suspendedTitle", { business: organization.name })}
            </h1>
            <p>{t("plan.suspendedBody")}</p>
            {organization.suspension_reason ? (
              <p className="font-medium">
                {t("plan.suspendedReason", { reason: organization.suspension_reason })}
              </p>
            ) : null}
            <p className="text-muted-foreground">{t("plan.suspendedHelp")}</p>
          </div>
        </div>
        {others.length ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{t("plan.switchBusiness")}</p>
            {others.map((m) => (
              <Button
                key={m.organization_id}
                variant="outline"
                className="w-full justify-start"
                onClick={() => void onSwitch(m.organization_id)}
              >
                <Building2 /> {m.organization_name}
              </Button>
            ))}
          </div>
        ) : null}
        <Button variant="ghost" className="w-full" onClick={() => void logout()}>
          <LogOut /> {t("account.logOut")}
        </Button>
      </div>
    </main>
  );
}
