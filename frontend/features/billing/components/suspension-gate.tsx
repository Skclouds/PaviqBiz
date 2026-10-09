"use client";

import type { ReactNode } from "react";

import { useSession } from "@/features/auth/session-provider";
import { SuspendedNotice } from "@/features/billing/components/suspended-notice";

/** The whole app is replaced by an explanation while the business is suspended. */
export function SuspensionGate({ children }: { children: ReactNode }) {
  const { organization } = useSession();
  return organization.suspended ? <SuspendedNotice /> : children;
}
