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
import { PASSWORD_MIN, signupSchema, type SignupValues } from "@/features/auth/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { useT } from "@/lib/i18n";
import { authService } from "@/services/auth-service";

export function SignupForm() {
  const router = useRouter();
  const { t, locale } = useT();
  const PASSWORD_HINT = t("auth.passwordHint", { min: PASSWORD_MIN });
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { full_name: "", email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await authService.signup({ ...values, locale });
      router.replace("/onboarding");
      router.refresh();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["full_name", "email", "password"]));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl text-brand-navy">{t("auth.signupTitle")}</CardTitle>
        <CardDescription>{t("auth.signupDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormAlert message={formError} />
          <FormField id="full_name" label={t("auth.yourName")} error={errors.full_name?.message}>
            <Input
              id="full_name"
              autoComplete="name"
              autoFocus
              {...fieldAria("full_name", errors.full_name?.message)}
              {...register("full_name")}
            />
          </FormField>
          <FormField id="email" label={t("auth.email")} error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              {...fieldAria("email", errors.email?.message)}
              {...register("email")}
            />
          </FormField>
          <FormField
            id="password"
            label={t("auth.password")}
            error={errors.password?.message}
            hint={PASSWORD_HINT}
          >
            <PasswordInput
              id="password"
              autoComplete="new-password"
              {...fieldAria("password", errors.password?.message, PASSWORD_HINT)}
              {...register("password")}
            />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : null}
            {t("auth.createAccountButton")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {t("auth.haveAccount")}{" "}
            <Link href="/login" className="font-medium text-brand-blue hover:underline">
              {t("auth.logIn")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
