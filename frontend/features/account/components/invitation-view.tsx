"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { INCOMPLETE_LINK, LinkProblem } from "@/features/account/components/link-problem";
import { roleLabel } from "@/features/auth/components/user-menu";
import { joinSchema, type JoinValues } from "@/features/auth/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { useLinkToken } from "@/lib/link-token";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";
import { invitationService } from "@/services/invitation-service";
import type { InvitationPreview, SessionData } from "@/types/auth";

type State =
  | { status: "loading" }
  | { status: "invalid"; message: string }
  | { status: "ready"; preview: InvitationPreview; me: SessionData | null };

const ASK_AGAIN = { href: "/login", label: "Go to log in" };

export function InvitationView() {
  const token = useLinkToken();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    Promise.all([
      invitationService.preview(token),
      // Who's signed in on this browser, if anyone.
      authService.me(controller.signal).catch(() => null),
    ]).then(
      ([preview, me]) => setState({ status: "ready", preview, me }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "invalid",
          message:
            error instanceof ApiError
              ? `${error.message} Ask the person who invited you to send a new invitation.`
              : "We couldn't open this invitation just now. Please try again.",
        });
      },
    );
    return () => controller.abort();
  }, [token, version]);

  const joined = (message: string) => {
    toast.success(message);
    router.replace("/dashboard");
    router.refresh();
  };

  if (token === null) {
    return <LinkProblem title="Link incomplete" message={INCOMPLETE_LINK} action={ASK_AGAIN} />;
  }
  if (token === undefined || state.status === "loading") {
    return <Skeleton className="h-80 rounded-xl" />;
  }
  if (state.status === "invalid") {
    return (
      <LinkProblem title="Can't open this invitation" message={state.message} action={ASK_AGAIN} />
    );
  }

  const { preview, me } = state;
  const inviter = preview.invited_by_name ?? "Someone";
  const header = (
    <CardHeader>
      <Users className="size-8 text-brand-blue" aria-hidden />
      <CardTitle className="text-xl text-brand-navy">Join {preview.organization_name}</CardTitle>
      <CardDescription>
        {inviter} invited <span className="font-medium text-foreground">{preview.email}</span> to
        join as <Badge variant="secondary">{roleLabel[preview.role]}</Badge>
      </CardDescription>
    </CardHeader>
  );

  if (me && me.user.email === preview.email) {
    return (
      <Card>
        {header}
        <CardContent>
          <AcceptButton token={token} business={preview.organization_name} onJoined={joined} />
        </CardContent>
      </Card>
    );
  }
  if (me) {
    return (
      <Card>
        {header}
        <CardContent className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            You&apos;re signed in as <span className="font-medium">{me.user.email}</span>. This
            invitation is for {preview.email}.
          </p>
          <Button
            variant="outline"
            onClick={() => void authService.logout().then(() => setVersion((v) => v + 1))}
          >
            Log out and continue
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (preview.account_exists) {
    const next = `/invite#token=${token}`;
    return (
      <Card>
        {header}
        <CardContent className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            You already have a PaviqBiz account. Log in as {preview.email} to accept.
          </p>
          <Button asChild>
            <Link href={`/login?next=${encodeURIComponent(next)}`}>Log in to accept</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      {header}
      <CardContent>
        <JoinForm token={token} email={preview.email} onJoined={joined} />
      </CardContent>
    </Card>
  );
}

function AcceptButton({
  token,
  business,
  onJoined,
}: {
  token: string;
  business: string;
  onJoined: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      onJoined((await invitationService.accept(token)).message ?? `Welcome to ${business}!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3">
      <FormAlert message={error} />
      <Button onClick={() => void accept()} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        Join {business}
      </Button>
    </div>
  );
}

function JoinForm({
  token,
  email,
  onJoined,
}: {
  token: string;
  email: string;
  onJoined: (message: string) => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<JoinValues>({
    resolver: zodResolver(joinSchema),
    defaultValues: { full_name: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await invitationService.accept(token, values);
      onJoined(result.message ?? "Welcome!");
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["full_name", "password"]));
    }
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <p className="text-sm text-muted-foreground">Create your account to join.</p>
      <FormAlert message={formError} />
      <FormField id="email" label="Email">
        <Input id="email" value={email} readOnly disabled />
      </FormField>
      <FormField id="full_name" label="Your name" error={errors.full_name?.message}>
        <Input
          id="full_name"
          autoComplete="name"
          autoFocus
          {...fieldAria("full_name", errors.full_name?.message)}
          {...register("full_name")}
        />
      </FormField>
      <FormField
        id="password"
        label="Choose a password"
        error={errors.password?.message}
        hint="At least 8 characters, with letters and numbers or symbols."
      >
        <PasswordInput
          id="password"
          autoComplete="new-password"
          {...fieldAria("password", errors.password?.message, "hint")}
          {...register("password")}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : null}
        Create account and join
      </Button>
    </form>
  );
}
