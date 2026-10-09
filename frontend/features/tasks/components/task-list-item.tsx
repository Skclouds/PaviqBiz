"use client";

import { AlarmClock, CalendarDays, Check, User } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PRIORITY_LABEL, formatReminder } from "@/features/tasks/constants";
import { cn } from "@/lib/utils";
import type { Task } from "@/types/task";
import { formatDate, todayDateOnly } from "@/utils/format";

interface TaskListItemProps {
  task: Task;
  onOpen: (task: Task) => void;
  onToggleDone: (task: Task) => void;
}

function dueLabel(task: Task): string | null {
  if (!task.due_date) return null;
  if (task.due_date === todayDateOnly()) return "Today";
  return formatDate(task.due_date);
}

export function TaskListItem({ task, onOpen, onToggleDone }: TaskListItemProps) {
  const done = task.status === "DONE";
  const due = dueLabel(task);

  return (
    <li className="flex items-start gap-3 rounded-xl border bg-card px-3 py-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        disabled={!task.can_edit}
        onClick={() => onToggleDone(task)}
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40",
          done
            ? "border-success bg-success text-white"
            : "border-muted-foreground/40 hover:border-brand-blue",
        )}
      >
        {done ? <Check className="size-3" strokeWidth={3} /> : null}
      </button>

      <button type="button" onClick={() => onOpen(task)} className="min-w-0 flex-1 text-left">
        <p className={cn("font-medium", done && "text-muted-foreground line-through")}>
          {task.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {due ? (
            <span
              className={cn(
                "inline-flex items-center gap-1",
                task.is_overdue && "font-medium text-destructive",
              )}
            >
              <CalendarDays className="size-3.5" aria-hidden />
              {task.is_overdue ? `Overdue · ${due}` : due}
            </span>
          ) : null}
          {task.assignee ? (
            <span className="inline-flex items-center gap-1">
              <User className="size-3.5" aria-hidden />
              {task.assignee.full_name}
            </span>
          ) : null}
          {task.customer ? <span className="truncate">{task.customer.name}</span> : null}
          {task.remind_at && !task.reminded_at && !done ? (
            <span className="inline-flex items-center gap-1">
              <AlarmClock className="size-3.5" aria-hidden />
              {formatReminder(task.remind_at)}
            </span>
          ) : null}
        </div>
      </button>

      {task.priority !== "MEDIUM" && !done ? (
        <Badge variant={task.priority === "HIGH" ? "destructive" : "outline"} className="shrink-0">
          {PRIORITY_LABEL[task.priority]}
        </Badge>
      ) : null}
    </li>
  );
}
