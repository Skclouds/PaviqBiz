import type { Metadata } from "next";

import { VerifyEmailView } from "@/features/account/components/verify-email-view";

export const metadata: Metadata = { title: "Confirm your email" };

export default function Page() {
  return <VerifyEmailView />;
}
