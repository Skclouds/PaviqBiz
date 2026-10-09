"use client";

import { Check, Copy, Loader2, PlugZap, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { KIND_LABEL } from "@/features/messaging/constants";
import { formatActivityTime } from "@/features/activity/describe";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { messagingService } from "@/services/messaging-service";
import type { MessageKind, MessagingSettings, MessagingSettingsInput } from "@/types/messaging";

const KINDS: MessageKind[] = ["INVOICE", "RECEIPT", "STATEMENT", "REMINDER"];

function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return "Could not save. Please try again.";
  const details = Array.isArray(error.details)
    ? (error.details as { field: string; message: string }[])
    : [];
  return details.length ? details.map((d) => d.message).join(" ") : error.message;
}

export function MessagingSettingsPanel() {
  const settings = useApiResource(messagingService.settings);
  const [override, setOverride] = useState<MessagingSettings | null>(null);
  const data = override ?? settings.data;

  if (settings.error) return <ErrorState onRetry={settings.reload} />;
  if (!data) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-6">
      <ModeBanner mode={data.provider_mode} />
      <WhatsAppCard data={data} onSaved={setOverride} />
      <WebhookCard data={data} />
      <TemplatesCard data={data} onSaved={setOverride} />
      <CostsCard data={data} onSaved={setOverride} />
      <EmailCard data={data} onSaved={setOverride} />
    </div>
  );
}

function ModeBanner({ mode }: { mode: MessagingSettings["provider_mode"] }) {
  if (mode === "meta") return null;
  return (
    <div
      role="status"
      className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden />
      {mode === "fake" ? (
        <p>
          <strong>Test mode.</strong> WhatsApp messages are recorded as sent but nothing reaches a
          phone. Emails go to the development mail catcher.
        </p>
      ) : (
        <p>WhatsApp isn&apos;t available on this PaviqBiz installation. Email still works.</p>
      )}
    </div>
  );
}

function useSave(onSaved: (s: MessagingSettings) => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (input: MessagingSettingsInput, message = "Saved") => {
    setSaving(true);
    setError(null);
    try {
      onSaved(await messagingService.updateSettings(input));
      toast.success(message);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}

function WhatsAppCard({
  data,
  onSaved,
}: {
  data: MessagingSettings;
  onSaved: (s: MessagingSettings) => void;
}) {
  const [phoneId, setPhoneId] = useState(data.phone_number_id ?? "");
  const [wabaId, setWabaId] = useState(data.waba_id ?? "");
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [checking, setChecking] = useState(false);
  const { saving, error, save } = useSave(onSaved);

  const saveConnection = async () => {
    const input: MessagingSettingsInput = { phone_number_id: phoneId, waba_id: wabaId };
    if (token) input.access_token = token;
    if (secret) input.app_secret = secret;
    if (await save(input, "WhatsApp details saved")) {
      setToken("");
      setSecret("");
    }
  };
  const check = async () => {
    setChecking(true);
    try {
      const result = await messagingService.checkConnection();
      if (result.ok) {
        toast.success(`Connected: ${result.display_phone_number ?? "number found"}`);
        onSaved(await messagingService.settings());
      } else {
        toast.error(result.message);
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">WhatsApp Business</CardTitle>
        <CardDescription>
          Messages go from your own WhatsApp Business number through Meta&apos;s WhatsApp Cloud API.
          Find these in Meta&apos;s WhatsApp Manager → API setup. Meta bills your account for
          business-initiated messages.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <FormAlert message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="wa-phone-id" label="Phone number ID">
            <Input
              id="wa-phone-id"
              inputMode="numeric"
              value={phoneId}
              onChange={(e) => setPhoneId(e.target.value)}
            />
          </FormField>
          <FormField id="wa-waba-id" label="WhatsApp Business account ID">
            <Input
              id="wa-waba-id"
              inputMode="numeric"
              value={wabaId}
              onChange={(e) => setWabaId(e.target.value)}
            />
          </FormField>
          <FormField
            id="wa-token"
            label="Access token"
            hint={
              data.has_access_token
                ? "Saved. Leave empty to keep it."
                : "A permanent (system user) token."
            }
          >
            <Input
              id="wa-token"
              type="password"
              autoComplete="off"
              value={token}
              placeholder={data.has_access_token ? "••••••••" : ""}
              onChange={(e) => setToken(e.target.value)}
            />
          </FormField>
          <FormField
            id="wa-secret"
            label="App secret"
            hint={
              data.has_app_secret
                ? "Saved. Leave empty to keep it."
                : "Needed to trust delivery updates (webhook)."
            }
          >
            <Input
              id="wa-secret"
              type="password"
              autoComplete="off"
              value={secret}
              placeholder={data.has_app_secret ? "••••••••" : ""}
              onChange={(e) => setSecret(e.target.value)}
            />
          </FormField>
        </div>
        {data.display_phone_number ? (
          <p className="flex items-center gap-2 text-sm text-success">
            <ShieldCheck className="size-4" aria-hidden />
            {data.display_phone_number}
            {data.verified_name ? ` · ${data.verified_name}` : ""}
            {data.connection_checked_at
              ? ` (checked ${formatActivityTime(data.connection_checked_at)})`
              : ""}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void saveConnection()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null} Save details
          </Button>
          <Button
            variant="outline"
            onClick={() => void check()}
            disabled={checking || !data.has_access_token || !data.phone_number_id}
          >
            {checking ? <Loader2 className="animate-spin" /> : <PlugZap />} Check connection
          </Button>
          <label className="ml-auto flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-brand-blue"
              checked={data.whatsapp_enabled}
              disabled={saving || (!data.has_access_token && !data.whatsapp_enabled)}
              onChange={(e) =>
                void save(
                  { whatsapp_enabled: e.target.checked },
                  e.target.checked ? "WhatsApp turned on" : "WhatsApp turned off",
                )
              }
            />
            Send by WhatsApp
          </label>
        </div>
      </CardContent>
    </Card>
  );
}

function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <FormField id={id} label={label}>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="font-mono text-xs" />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Copy ${label}`}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => setCopied(true));
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
    </FormField>
  );
}

function WebhookCard({ data }: { data: MessagingSettings }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Delivery updates (webhook)</CardTitle>
        <CardDescription>
          In your Meta app → WhatsApp → Configuration, set this callback URL and verify token, and
          subscribe to the <strong>messages</strong> field. Without it, messages show as
          &ldquo;Sent&rdquo; but never &ldquo;Delivered&rdquo; or &ldquo;Read&rdquo;, and STOP
          replies aren&apos;t seen.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <CopyField id="wa-webhook" label="Callback URL" value={data.webhook_url} />
        <CopyField id="wa-verify" label="Verify token" value={data.verify_token} />
        <p className="text-xs text-muted-foreground">
          {data.last_webhook_at
            ? `Last update received ${formatActivityTime(data.last_webhook_at)}.`
            : "No updates received yet."}
        </p>
      </CardContent>
    </Card>
  );
}

function TemplatesCard({
  data,
  onSaved,
}: {
  data: MessagingSettings;
  onSaved: (s: MessagingSettings) => void;
}) {
  const [names, setNames] = useState<Record<MessageKind, string>>(data.templates);
  const [language, setLanguage] = useState(data.template_language);
  const { saving, error, save } = useSave(onSaved);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Message templates</CardTitle>
        <CardDescription>
          WhatsApp only allows business-initiated messages that use templates you&apos;ve had
          approved. Create each one in WhatsApp Manager (category <strong>Utility</strong>) with
          exactly this wording, then enter its name here.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <FormAlert message={error} />
        {KINDS.map((kind) => (
          <div key={kind} className="grid gap-2 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <FormField id={`tpl-${kind}`} label={KIND_LABEL[kind]}>
              <Input
                id={`tpl-${kind}`}
                value={names[kind]}
                onChange={(e) => setNames({ ...names, [kind]: e.target.value })}
                className="font-mono text-xs"
              />
            </FormField>
            <div className="rounded-lg bg-muted/50 p-3 text-xs">
              <p className="mb-1 font-medium text-muted-foreground">
                {data.template_has_document[kind] ? "Header: Document (PDF) · " : ""}Body:
              </p>
              <p className="font-mono">{data.template_bodies[kind]}</p>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-3">
          <FormField id="tpl-lang" label="Template language code" hint="e.g. en, en_US, hi">
            <Input
              id="tpl-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-32"
            />
          </FormField>
          <Button
            onClick={() =>
              void save({ templates: names, template_language: language }, "Templates saved")
            }
            disabled={saving}
          >
            {saving ? <Loader2 className="animate-spin" /> : null} Save templates
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CostsCard({
  data,
  onSaved,
}: {
  data: MessagingSettings;
  onSaved: (s: MessagingSettings) => void;
}) {
  const [cost, setCost] = useState(data.cost_per_message ?? "");
  const [limit, setLimit] = useState(data.monthly_limit?.toString() ?? "");
  const { saving, error, save } = useSave(onSaved);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Cost and limit</CardTitle>
        <CardDescription>
          Meta sets WhatsApp prices and changes them from time to time. Enter what Meta currently
          charges you for a Utility message in India, so PaviqBiz can estimate your spend. A monthly
          limit stops WhatsApp sending once reached (email still works).
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <FormAlert message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="wa-cost" label="Cost per message (₹)" hint="Leave empty if not known">
            <Input
              id="wa-cost"
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </FormField>
          <FormField
            id="wa-limit"
            label="WhatsApp messages per month"
            hint="Leave empty for no limit"
          >
            <Input
              id="wa-limit"
              inputMode="numeric"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </FormField>
        </div>
        <Button
          className="justify-self-start"
          disabled={saving}
          onClick={() =>
            void save(
              {
                cost_per_message: cost.trim() || null,
                monthly_limit: limit.trim() ? Number(limit) : null,
              },
              "Cost and limit saved",
            )
          }
        >
          {saving ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      </CardContent>
    </Card>
  );
}

function EmailCard({
  data,
  onSaved,
}: {
  data: MessagingSettings;
  onSaved: (s: MessagingSettings) => void;
}) {
  const { saving, save } = useSave(onSaved);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Email</CardTitle>
        <CardDescription>
          Emails come from PaviqBiz&apos;s address with your business name. Replies go to{" "}
          {data.email_reply_to ? (
            <strong>{data.email_reply_to}</strong>
          ) : (
            "your business email (add it in Settings → Business)"
          )}
          .
        </CardDescription>
      </CardHeader>
      <CardContent>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-brand-blue"
            checked={data.email_enabled}
            disabled={saving}
            onChange={(e) =>
              void save(
                { email_enabled: e.target.checked },
                e.target.checked ? "Email turned on" : "Email turned off",
              )
            }
          />
          Send to customers by email
        </label>
      </CardContent>
    </Card>
  );
}
