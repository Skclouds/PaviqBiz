"use client";

import {
  History,
  Loader2,
  MessageSquarePlus,
  SendHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/features/auth/session-provider";
import { AnswerBubble, QuestionBubble } from "@/features/assistant/components/message-item";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { assistantService } from "@/services/assistant-service";
import type {
  AssistantAction,
  AssistantMessage,
  AssistantStatus,
  Conversation,
} from "@/types/assistant";
import { formatDate } from "@/utils/format";

// Example questions to get started (they are questions, not answers).
const SUGGESTIONS = [
  "How much money is pending from customers?",
  "Which customers have overdue payments?",
  "What were my sales last month?",
  "Show me my top-selling products this month.",
  "Summarise my expenses this week.",
  "Find products that need restocking.",
  "Summarise today's business.",
  "Create a task to call a customer tomorrow at 11 AM.",
];

export function AssistantView() {
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useSession();
  const status = useApiResource(assistantService.status);
  const conversations = useApiResource(assistantService.conversations);

  const [conversationId, setConversationId] = useState<string | null>(params.get("c"));
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [draft, setDraft] = useState(params.get("q") ?? "");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Open a saved conversation (from the list or ?c=).
  const openConversation = useCallback(
    async (id: string | null) => {
      setConversationId(id);
      setError(null);
      router.replace(id ? `/assistant?c=${id}` : "/assistant", { scroll: false });
      if (!id) {
        setMessages([]);
        return;
      }
      setLoadingConversation(true);
      try {
        setMessages((await assistantService.conversation(id)).messages);
      } catch (e) {
        setMessages([]);
        setConversationId(null);
        toast.error(e instanceof ApiError ? e.message : "Couldn't open that conversation.");
      } finally {
        setLoadingConversation(false);
      }
    },
    [router],
  );

  const initial = useRef(params.get("c"));
  useEffect(() => {
    if (initial.current) void openConversation(initial.current);
  }, [openConversation]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const send = async (question: string) => {
    const text = question.trim();
    if (!text || pending) return;
    setError(null);
    setPending(text);
    setDraft("");
    try {
      const result = await assistantService.ask(text, conversationId);
      setMessages((m) => [...m, result.question, result.answer]);
      if (result.conversation.id !== conversationId) {
        setConversationId(result.conversation.id);
        router.replace(`/assistant?c=${result.conversation.id}`, { scroll: false });
      }
      conversations.reload();
      status.reload();
    } catch (e) {
      setDraft(text); // keep the question so they can try again
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      if (e instanceof ApiError && e.status === 403) status.reload();
    } finally {
      setPending(null);
    }
  };

  const updateAction = (action: AssistantAction) =>
    setMessages((list) =>
      list.map((m) => ({
        ...m,
        actions: m.actions.map((a) => (a.id === action.id ? action : a)),
      })),
    );

  const remove = async (id: string) => {
    try {
      await assistantService.deleteConversation(id);
      if (id === conversationId) void openConversation(null);
      conversations.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't delete it. Please try again.");
    }
  };

  if (status.error) return <ErrorState onRetry={status.reload} />;
  if (!status.data) return <Skeleton className="h-[32rem]" />;
  const s = status.data;

  const history = (
    <ConversationList
      items={conversations.data}
      error={conversations.error}
      activeId={conversationId}
      onOpen={(id) => void openConversation(id)}
      onDelete={(id) => void remove(id)}
    />
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Assistant"
        description="Ask about your business in plain words. Answers come from your PaviqBiz records."
        actions={
          <div className="flex gap-2">
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm" className="lg:hidden">
                  <History /> History
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-80">
                <SheetHeader>
                  <SheetTitle>Your conversations</SheetTitle>
                  <SheetDescription>Only you can see these.</SheetDescription>
                </SheetHeader>
                <div className="px-4">{history}</div>
              </SheetContent>
            </Sheet>
            <Button variant="outline" size="sm" onClick={() => void openConversation(null)}>
              <MessageSquarePlus /> New
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <aside className="hidden lg:block" aria-label="Your conversations">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Your conversations (only you can see them)
          </p>
          {history}
        </aside>

        <section className="flex min-h-[28rem] flex-col rounded-2xl border bg-muted/20">
          <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
            {loadingConversation ? (
              <Skeleton className="h-40" />
            ) : messages.length === 0 && !pending ? (
              <Welcome status={s} onPick={(q) => (s.available ? void send(q) : setDraft(q))} />
            ) : (
              messages.map((m) =>
                m.role === "USER" ? (
                  <QuestionBubble key={m.id} text={m.content} />
                ) : (
                  <AnswerBubble key={m.id} message={m} onActionChange={updateAction} />
                ),
              )
            )}
            {pending ? (
              <>
                <QuestionBubble text={pending} pending />
                <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Looking through your records…
                </p>
              </>
            ) : null}
            <div ref={endRef} />
          </div>

          <div className="space-y-2 border-t bg-card p-3">
            <Unavailable status={s} canManageBilling={can("billing:manage")} />
            <FormAlert message={error} />
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(draft);
              }}
            >
              <label htmlFor="assistant-question" className="sr-only">
                Your question
              </label>
              <Textarea
                id="assistant-question"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                placeholder={
                  s.available
                    ? "Ask about sales, dues, stock, tasks…"
                    : "The assistant isn't available right now"
                }
                maxLength={1000}
                rows={2}
                disabled={!s.available || pending !== null}
                className="min-h-12 resize-none"
              />
              <Button
                type="submit"
                size="icon"
                aria-label="Ask"
                disabled={!s.available || pending !== null || !draft.trim()}
              >
                {pending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
              </Button>
            </form>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The assistant can make mistakes; check important figures before acting. It never
              changes your records without your confirmation. To write answers, your question and
              the figures it looks up are sent to Anthropic (Claude).
              {s.questions_limit !== null
                ? ` ${s.questions_used} of ${s.questions_limit} questions used this month by your business.`
                : ""}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function Welcome({ status, onPick }: { status: AssistantStatus; onPick: (q: string) => void }) {
  return (
    <div className="mx-auto max-w-xl space-y-4 py-6 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-tint text-brand-blue">
        <Sparkles className="size-6" aria-hidden />
      </span>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-brand-navy">What would you like to know?</h2>
        <p className="text-sm text-muted-foreground">
          I can look at: {status.areas.join(", ") || "nothing for your role yet"}. I&apos;ll tell
          you which period every figure covers.
        </p>
      </div>
      <ul className="flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((q) => (
          <li key={q}>
            <button
              type="button"
              onClick={() => onPick(q)}
              className="rounded-full border bg-card px-3 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {q}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Unavailable({
  status,
  canManageBilling,
}: {
  status: AssistantStatus;
  canManageBilling: boolean;
}) {
  if (status.available) return null;
  const owner = canManageBilling;
  const text = {
    not_configured:
      "The assistant isn't switched on for PaviqBiz yet. Everything else works as usual.",
    not_in_plan: owner
      ? "The AI assistant isn't included in your current plan."
      : "The AI assistant isn't included in your business's plan. Ask the owner if you'd like it.",
    limit_reached: owner
      ? "Your business has used this month's assistant questions. The count starts again on the 1st."
      : "Your business has used this month's assistant questions. The count starts again on the 1st, or the owner can upgrade.",
    ok: "",
  }[status.reason];
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
    >
      <span>{text}</span>
      {owner && (status.reason === "not_in_plan" || status.reason === "limit_reached") ? (
        <Button asChild size="sm" variant="outline">
          <Link href="/settings?tab=billing">See plans</Link>
        </Button>
      ) : null}
    </div>
  );
}

function ConversationList({
  items,
  error,
  activeId,
  onOpen,
  onDelete,
}: {
  items: Conversation[] | undefined;
  error: unknown;
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (error) return <p className="text-sm text-muted-foreground">Couldn&apos;t load history.</p>;
  if (!items) return <Skeleton className="h-32" />;
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">No conversations yet.</p>;
  }
  return (
    <ul className="space-y-1">
      {items.map((c) => (
        <li key={c.id} className="group flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpen(c.id)}
            aria-current={c.id === activeId ? "true" : undefined}
            className={cn(
              "min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted",
              c.id === activeId && "bg-brand-tint font-medium text-brand-navy",
            )}
          >
            <span className="block truncate">{c.title}</span>
            <span className="block text-[11px] text-muted-foreground">
              {formatDate(c.updated_at)}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 opacity-60 hover:opacity-100"
            aria-label={`Delete “${c.title}”`}
            onClick={() => onDelete(c.id)}
          >
            <Trash2 className="size-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
