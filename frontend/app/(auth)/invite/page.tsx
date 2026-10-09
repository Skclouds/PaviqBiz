import type { Metadata } from "next";

import { InvitationView } from "@/features/account/components/invitation-view";

export const metadata: Metadata = { title: "Join a business" };

export default function Page() {
  return <InvitationView />;
}
