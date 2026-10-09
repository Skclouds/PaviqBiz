"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2, MailWarning } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/features/auth/session-provider";
import { changePasswordSchema, type ChangePasswordValues } from "@/features/auth/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { authService } from "@/services/auth-service";

/** Settings → Account: who you are, and your password. */
export function AccountSettings() {
  const { session } = useSession();
  const { user } = session;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">Your account</CardTitle>
          <CardDescription>You use this login for every business you belong to.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Name</p>
            <p className="font-medium">{user.full_name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Email</p>
            <p className="font-medium break-all">{user.email}</p>
            {user.email_verified ? (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-success">
                <CheckCircle2 className="size-3.5" aria-hidden /> Confirmed
              </p>
            ) : (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-warning-foreground">
                <MailWarning className="size-3.5" aria-hidden /> Not confirmed yet
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      <ChangePasswordCard />
    </div>
  );
}

function ChangePasswordCard() {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current_password: "", new_password: "", confirm: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      toast.success(await authService.changePassword(values.current_password, values.new_password));
      reset();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["current_password", "new_password"]));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Change password</CardTitle>
        <CardDescription>
          You&apos;ll stay signed in here; every other device will be signed out.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid max-w-md gap-4" noValidate>
          <FormAlert message={formError} />
          <FormField
            id="current_password"
            label="Current password"
            error={errors.current_password?.message}
          >
            <PasswordInput
              id="current_password"
              autoComplete="current-password"
              {...fieldAria("current_password", errors.current_password?.message)}
              {...register("current_password")}
            />
          </FormField>
          <FormField id="new_password" label="New password" error={errors.new_password?.message}>
            <PasswordInput
              id="new_password"
              autoComplete="new-password"
              {...fieldAria("new_password", errors.new_password?.message)}
              {...register("new_password")}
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
          <div>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Change password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
