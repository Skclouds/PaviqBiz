"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { INCOMPLETE_LINK, LinkProblem } from "@/features/account/components/link-problem";
import { useLinkToken } from "@/lib/link-token";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";

type Result = { ok: true; message: string } | { ok: false; message: string };

// Signed-in people can resend from the dashboard banner; others log in first.
const RESEND = { href: "/dashboard", label: "Go to PaviqBiz" };

/** Opened from the confirmation email: confirms straight away. */
export function VerifyEmailView() {
  const token = useLinkToken();
  const [result, setResult] = useState<Result | null>(null);
  const started = useRef(false); // one request, even when React runs effects twice in development

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    authService.verifyEmail(token).then(
      (message) => setResult({ ok: true, message }),
      (error: unknown) =>
        setResult({
          ok: false,
          message:
            error instanceof ApiError
              ? error.message
              : "We couldn't confirm your email just now. Please try the link again.",
        }),
    );
  }, [token]);

  if (token === null) {
    return <LinkProblem title="Link incomplete" message={INCOMPLETE_LINK} action={RESEND} />;
  }
  if (!result) {
    return (
      <Card>
        <CardHeader className="items-center text-center">
          <Loader2 className="size-8 animate-spin text-brand-blue" aria-hidden />
          <CardTitle className="text-xl text-brand-navy">Confirming your email…</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  if (!result.ok) {
    return (
      <LinkProblem
        title="Couldn't confirm your email"
        message={`${result.message} You can send a new link from the banner in PaviqBiz.`}
        action={RESEND}
      />
    );
  }
  return (
    <Card>
      <CardHeader>
        <CheckCircle2 className="size-8 text-success" aria-hidden />
        <CardTitle className="text-xl text-brand-navy">Email confirmed</CardTitle>
        <CardDescription>{result.message}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild className="w-full">
          <Link href="/dashboard">Continue to PaviqBiz</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
