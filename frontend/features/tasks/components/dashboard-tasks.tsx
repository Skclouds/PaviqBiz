"use client";

import { ListChecks } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskListItem } from "@/features/tasks/components/task-list-item";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { taskService } from "@/services/task-service";
import type { Task } from "@/types/task";

/** Dashboard card: the signed-in user's open tasks, soonest due first. */
export function DashboardTasks() {
  const router = useRouter();
  const fetchMine = useCallback(
    (signal: AbortSignal) =>
      taskService.list({ status: "open", assignee: "me", sort: "due_date", page_size: 5 }, signal),
    [],
  );
  const mine = useApiResource(fetchMine);
  const summary = useApiResource(taskService.summary);

  const toggleDone = async (task: Task) => {
    try {
      await taskService.update(task.id, { status: "DONE" });
      toast.success("Task done");
      mine.reload();
      summary.reload();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not update the task.");
    }
  };

  const counts = summary.data;
  const subtitle = counts
    ? [
        counts.mine_overdue ? `${counts.mine_overdue} overdue` : null,
        counts.mine_due_today ? `${counts.mine_due_today} due today` : null,
        `${counts.mine_open} open`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="space-y-1">
          <CardTitle className="text-brand-navy">Your tasks</CardTitle>
          {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        <Button asChild variant="link" size="sm" className="px-0">
          <Link href="/tasks">View all</Link>
        </Button>
      </CardHeader>
      <CardContent>
        {!mine.data ? (
          <Skeleton className="h-24" />
        ) : mine.data.data.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="Nothing on your plate"
            description="Tasks assigned to you will appear here."
          />
        ) : (
          <ul className="grid gap-2">
            {mine.data.data.map((task) => (
              <TaskListItem
                key={task.id}
                task={task}
                onOpen={(t) => router.push(`/tasks?task=${t.id}`)}
                onToggleDone={toggleDone}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
