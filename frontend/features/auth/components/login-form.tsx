"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { loginSchema, type LoginValues } from "@/features/auth/schemas";
import { applyApiErrors, safeNextPath } from "@/lib/form-errors";
import { useT } from "@/lib/i18n";
import { authService } from "@/services/auth-service";

export function LoginForm() {
  const router = useRouter();
  const { t } = useT();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const session = await authService.login(values);
      const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      // An invitation link wins even without a business yet: accepting it gives them one.
      // Without a business, only invitations (and, for PaviqLabs staff, the admin console)
      // make sense; everyone else sets up their business first.
      const allowed =
        session.organization ||
        next.startsWith("/invite") ||
        (session.platform_role && next.startsWith("/admin"));
      router.replace(allowed ? next : "/onboarding");
      router.refresh();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["email", "password"]));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl text-brand-navy">{t("auth.logIn")}</CardTitle>
        <CardDescription>{t("auth.welcomeBack")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormAlert message={formError} />
          <FormField id="email" label={t("auth.email")} error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              autoFocus
              {...fieldAria("email", errors.email?.message)}
              {...register("email")}
            />
          </FormField>
          <FormField
            id="password"
            label={t("auth.password")}
            error={errors.password?.message}
            action={
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-brand-blue hover:underline"
              >
                {t("auth.forgot")}
              </Link>
            }
          >
            <PasswordInput
              id="password"
              autoComplete="current-password"
              {...fieldAria("password", errors.password?.message)}
              {...register("password")}
            />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : null}
            {t("auth.logIn")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {t("auth.newHere")}{" "}
            <Link href="/signup" className="font-medium text-brand-blue hover:underline">
              {t("auth.createAccount")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
