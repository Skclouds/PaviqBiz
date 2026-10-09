import type { ReactNode } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { UserMenu } from "@/features/auth/components/user-menu";
import { VerifyEmailBanner } from "@/features/account/components/verify-email-banner";
import { PlanBanner } from "@/features/billing/components/plan-banner";
import { SuspensionGate } from "@/features/billing/components/suspension-gate";
import { SessionProvider } from "@/features/auth/session-provider";
import { NotificationBell } from "@/features/notifications/components/notification-bell";

/** Everything under (dashboard) requires a signed-in user with an active business. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <SuspensionGate>
        <AppShell
          headerActions={
            <div className="flex items-center gap-1">
              <NotificationBell />
              <UserMenu />
            </div>
          }
        >
          <VerifyEmailBanner />
          <PlanBanner />
          {children}
        </AppShell>
      </SuspensionGate>
    </SessionProvider>
  );
}
