"use client";

import { CheckCircle2, ClipboardList, Info, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AnswerText } from "@/features/assistant/answer-text";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { assistantService } from "@/services/assistant-service";
import type { AssistantAction, AssistantMessage } from "@/types/assistant";

export function QuestionBubble({ text, pending = false }: { text: string; pending?: boolean }) {
  return (
    <div className="flex justify-end">
      <div
        className={cn(
          "max-w-[85%] rounded-2xl rounded-br-sm bg-brand-navy px-4 py-2.5 text-sm whitespace-pre-wrap text-white",
          pending && "opacity-80",
        )}
      >
        {text}
      </div>
    </div>
  );
}

export function AnswerBubble({
  message,
  onActionChange,
}: {
  message: AssistantMessage;
  onActionChange: (action: AssistantAction) => void;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] space-y-3 rounded-2xl rounded-bl-sm border bg-card px-4 py-3">
        <AnswerText text={message.content} />
        {message.actions.map((action) => (
          <ActionCard key={action.id} action={action} onChange={onActionChange} />
        ))}
        {message.sources.length ? (
          <div className="border-t pt-2">
            <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Info className="size-3" aria-hidden /> Based on your PaviqBiz records
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {message.sources.map((s) => (
                <li
                  key={`${s.tool}-${s.label}-${s.period}`}
                  className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground"
                >
                  {s.label}
                  {s.period ? ` · ${s.period}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ActionCard({
  action,
  onChange,
}: {
  action: AssistantAction;
  onChange: (action: AssistantAction) => void;
}) {
  const [busy, setBusy] = useState<"confirm" | "cancel" | null>(null);

  const run = async (kind: "confirm" | "cancel") => {
    setBusy(kind);
    try {
      const updated =
        kind === "confirm"
          ? await assistantService.confirm(action.id)
          : await assistantService.cancel(action.id);
      onChange(updated);
      if (updated.status === "CONFIRMED") toast.success("Task created.");
      if (updated.status === "FAILED")
        toast.error(updated.error ?? "The task couldn't be created.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-brand-blue/30 bg-brand-tint/60 p-3 text-sm">
      <p className="flex gap-2 font-medium text-brand-navy">
        <ClipboardList className="mt-0.5 size-4 shrink-0" aria-hidden />
        {action.summary}
      </p>
      {action.status === "PROPOSED" ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void run("confirm")} disabled={busy !== null}>
            {busy === "confirm" ? <Loader2 className="animate-spin" /> : null}
            Confirm and create
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void run("cancel")}
            disabled={busy !== null}
          >
            Not now
          </Button>
          <span className="text-xs text-muted-foreground">Nothing happens until you confirm.</span>
        </div>
      ) : action.status === "CONFIRMED" ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-success">
          <CheckCircle2 className="size-4" aria-hidden /> Task created.
          {action.result ? (
            <Link href={action.result.link} className="font-medium text-brand-blue underline">
              Open task
            </Link>
          ) : null}
        </p>
      ) : action.status === "FAILED" ? (
        <p className="mt-2 flex gap-2 text-destructive">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Not created: {action.error ?? "something went wrong"}
        </p>
      ) : (
        <p className="mt-2 text-muted-foreground">Dismissed. Nothing was created.</p>
      )}
    </div>
  );
}
