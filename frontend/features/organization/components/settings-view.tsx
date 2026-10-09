"use client";

import { useSearchParams } from "next/navigation";

import { PageHeader } from "@/components/common/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { ActivitySettings } from "@/features/organization/components/activity-settings";
import { AccountSettings } from "@/features/account/components/account-settings";
import { BillingSettings } from "@/features/billing/components/billing-settings";
import { BusinessSettings } from "@/features/organization/components/business-settings";
import { MessagingSettingsPanel } from "@/features/messaging/components/messaging-settings";
import { InvoiceSettings } from "@/features/organization/components/invoice-settings";
import { TeamSettings } from "@/features/organization/components/team-settings";

export function SettingsView() {
  const { organization, can } = useSession();
  const requested = useSearchParams().get("tab");
  const tabs = ["business", "team", "account", "billing", "messaging", "activity"];

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description={`Manage ${organization.name}.`} />
      <Tabs
        defaultValue={requested && tabs.includes(requested) ? requested : "business"}
        className="gap-4"
      >
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="business">Business</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="account">Account</TabsTrigger>
          {can("billing:manage") ? (
            <TabsTrigger value="billing">Plan &amp; billing</TabsTrigger>
          ) : null}
          {can("messaging:manage") ? <TabsTrigger value="messaging">Messaging</TabsTrigger> : null}
          {can("activity:view") ? <TabsTrigger value="activity">Activity</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="business" className="space-y-6">
          <BusinessSettings />
          <InvoiceSettings />
        </TabsContent>
        <TabsContent value="team">
          <TeamSettings />
        </TabsContent>
        <TabsContent value="account">
          <AccountSettings />
        </TabsContent>
        {can("billing:manage") ? (
          <TabsContent value="billing">
            <BillingSettings />
          </TabsContent>
        ) : null}
        {can("messaging:manage") ? (
          <TabsContent value="messaging">
            <MessagingSettingsPanel />
          </TabsContent>
        ) : null}
        {can("activity:view") ? (
          <TabsContent value="activity">
            <ActivitySettings />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
