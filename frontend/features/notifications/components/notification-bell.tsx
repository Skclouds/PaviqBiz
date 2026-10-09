"use client";

import {
  AlarmClock,
  Bell,
  CalendarX,
  CheckCheck,
  HandCoins,
  PackageMinus,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { notificationService } from "@/services/task-service";
import type { AppNotification } from "@/types/task";

const POLL_MS = 60_000;

const KIND_ICON: Record<AppNotification["kind"], LucideIcon> = {
  TASK_ASSIGNED: UserPlus,
  TASK_REMINDER: AlarmClock,
  LOW_STOCK: PackageMinus,
  PROMISE_DUE: HandCoins,
  PROMISE_BROKEN: CalendarX,
};

const timeFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * Header bell. Polls the unread count every minute (and when the tab regains focus); that poll
 * is also what delivers task reminders as they come due (see backend NotificationService).
 */
export function NotificationBell() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);

  const refreshCount = useCallback(() => {
    notificationService.unreadCount().then(setCount, () => undefined);
  }, []);

  useEffect(() => {
    refreshCount();
    const timer = setInterval(refreshCount, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshCount();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshCount]);

  const loadItems = useCallback(() => {
    setItems(null);
    notificationService.list({ page_size: 15 }).then(
      (page) => setItems(page.data),
      () => setItems([]),
    );
  }, []);

  const openItem = async (item: AppNotification) => {
    setOpen(false);
    if (!item.is_read) {
      await notificationService.markRead(item.id).catch(() => undefined);
      refreshCount();
    }
    if (item.link) router.push(item.link);
  };

  const markAll = async () => {
    await notificationService.markAllRead().catch(() => undefined);
    setCount(0);
    setItems((current) => current?.map((n) => ({ ...n, is_read: true })) ?? null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) loadItems();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        >
          <Bell />
          {count ? (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white tabular-nums">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-4 py-2">
          <p className="text-sm font-semibold">Notifications</p>
          {count ? (
            <Button variant="ghost" size="sm" onClick={() => void markAll()}>
              <CheckCheck /> Mark all read
            </Button>
          ) : null}
        </div>
        {items === null ? (
          <div className="grid gap-2 p-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            You&apos;re all caught up.
          </p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((item) => {
              const Icon = KIND_ICON[item.kind];
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(item)}
                    className={cn(
                      "flex w-full gap-3 px-4 py-3 text-left text-sm hover:bg-accent",
                      !item.is_read && "bg-brand-tint/60",
                    )}
                  >
                    <Icon className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block", !item.is_read && "font-medium")}>
                        {item.title}
                      </span>
                      {item.body ? (
                        <span className="block text-xs text-muted-foreground">{item.body}</span>
                      ) : null}
                      <span className="block text-xs text-muted-foreground">
                        {timeFormatter.format(new Date(item.created_at))}
                      </span>
                    </span>
                    {!item.is_read ? (
                      <span
                        className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-blue"
                        aria-label="Unread"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
