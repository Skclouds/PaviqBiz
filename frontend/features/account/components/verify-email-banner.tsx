"use client";

import { Loader2, MailWarning } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session-provider";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";

/** Until the email is confirmed: a reminder with "Resend". Disappears once confirmed. */
export function VerifyEmailBanner() {
  const { session, reload } = useSession();
  const [busy, setBusy] = useState(false);
  const verified = session.user.email_verified;

  // Confirmed in another tab or on the phone? Notice when they come back to this tab.
  useEffect(() => {
    if (verified) return;
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [verified, reload]);

  if (verified) return null;

  const resend = async () => {
    setBusy(true);
    try {
      toast.success(await authService.resendVerification());
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : "Couldn't send the email. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="mb-6 flex flex-col gap-3 rounded-xl border border-brand-blue/30 bg-brand-tint px-4 py-3 text-sm sm:flex-row sm:items-center print:hidden"
    >
      <MailWarning className="size-5 shrink-0 text-brand-blue" aria-hidden />
      <p className="flex-1">
        <span className="font-medium">Please confirm your email.</span> We sent a link to{" "}
        {session.user.email}. Confirming lets you invite your team and receive account emails.
      </p>
      <Button size="sm" variant="outline" onClick={() => void resend()} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        Resend email
      </Button>
    </div>
  );
}
