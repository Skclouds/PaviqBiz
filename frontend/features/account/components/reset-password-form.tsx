"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { INCOMPLETE_LINK, LinkProblem } from "@/features/account/components/link-problem";
import { resetPasswordSchema, type ResetPasswordValues } from "@/features/auth/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { useLinkToken } from "@/lib/link-token";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";

const NEW_LINK = { href: "/forgot-password", label: "Get a new link" };

export function ResetPasswordForm() {
  const token = useLinkToken();
  const [done, setDone] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  const onSubmit = handleSubmit(async ({ password }) => {
    if (!token) return;
    setFormError(null);
    try {
      setDone(await authService.resetPassword(token, password));
    } catch (error) {
      if (error instanceof ApiError && error.code.startsWith("LINK_")) {
        setLinkError(error.message);
        return;
      }
      setFormError(applyApiErrors(error, setError, ["password"]));
    }
  });

  if (token === undefined) return <Skeleton className="h-72 rounded-xl" />;
  if (!token)
    return <LinkProblem title="Link incomplete" message={INCOMPLETE_LINK} action={NEW_LINK} />;
  if (linkError)
    return <LinkProblem title="Can't use this link" message={linkError} action={NEW_LINK} />;
  if (done) {
    return (
      <Card>
        <CardHeader>
          <CheckCircle2 className="size-8 text-success" aria-hidden />
          <CardTitle className="text-xl text-brand-navy">Password changed</CardTitle>
          <CardDescription>
            {done} For your security, you&apos;ve been signed out on every device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full">
            <Link href="/login">Log in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl text-brand-navy">Choose a new password</CardTitle>
        <CardDescription>
          At least 8 characters, with letters and numbers or symbols.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormAlert message={formError} />
          <FormField id="password" label="New password" error={errors.password?.message}>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              autoFocus
              {...fieldAria("password", errors.password?.message)}
              {...register("password")}
            />
          </FormField>
          <FormField id="confirm" label="Type it again" error={errors.confirm?.message}>
            <PasswordInput
              id="confirm"
              autoComplete="new-password"
              {...fieldAria("confirm", errors.confirm?.message)}
              {...register("confirm")}
            />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : null}
            Change password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
