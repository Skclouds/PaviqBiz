"use client";

import { ListChecks, Plus, SearchX } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { TaskDialog } from "@/features/tasks/components/task-dialog";
import { TaskListItem } from "@/features/tasks/components/task-list-item";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { organizationService } from "@/services/organization-service";
import { taskService } from "@/services/task-service";
import type { Task, TaskListParams } from "@/types/task";

type View = "mine" | "open" | "overdue" | "done";

const VIEW_PARAMS: Record<View, TaskListParams> = {
  mine: { status: "open", assignee: "me" },
  open: { status: "open" },
  overdue: { status: "open", due: "overdue" },
  done: { status: "done", sort: "-created_at" },
};

const EMPTY: Record<View, { title: string; description?: string }> = {
  mine: { title: "Nothing on your plate", description: "Tasks assigned to you will show up here." },
  open: {
    title: "No open tasks",
    description: "Add a task to keep track of follow-ups, deliveries and errands.",
  },
  overdue: { title: "Nothing overdue", description: "Nice work." },
  done: { title: "No completed tasks yet" },
};

export function TasksView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { session } = useSession();
  const [view, setView] = useState<View>("mine");
  const [page, setPage] = useState(1);
  const [quickTitle, setQuickTitle] = useState("");
  const [adding, setAdding] = useState(false);
  // undefined = dialog closed, null = new task, Task = edit that task
  const [dialogTask, setDialogTask] = useState<Task | null | undefined>(undefined);

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      taskService.list({ ...VIEW_PARAMS[view], page, page_size: 50 }, signal),
    [view, page],
  );
  const list = useApiResource(fetchPage);
  const members = useApiResource(organizationService.listMembers);
  const tasks = list.data?.data ?? [];

  // Next.js keeps visited pages alive but hidden (React <Activity>) for instant Back. Close the
  // dialog when this page is hidden, so coming back doesn't show a stale, half-open dialog.
  useLayoutEffect(() => () => setDialogTask(undefined), []);

  // Deep link from a notification: /tasks?task=<id> opens that task.
  const linkedTaskId = searchParams.get("task");
  useEffect(() => {
    if (!linkedTaskId) return;
    const controller = new AbortController();
    taskService.get(linkedTaskId, controller.signal).then(setDialogTask, (error: unknown) => {
      if (!controller.signal.aborted) {
        toast.error(error instanceof ApiError ? error.message : "Could not open the task.");
      }
    });
    return () => controller.abort();
  }, [linkedTaskId]);

  const closeDialog = () => {
    setDialogTask(undefined);
    if (linkedTaskId) router.replace(pathname, { scroll: false });
  };

  const quickAdd = async () => {
    const title = quickTitle.trim();
    if (!title) return;
    setAdding(true);
    try {
      // From "My tasks", a quick task is yours; otherwise it's unassigned.
      await taskService.create({ title, assignee_id: view === "mine" ? session.user.id : null });
      setQuickTitle("");
      list.reload();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not add the task.");
    } finally {
      setAdding(false);
    }
  };

  const toggleDone = async (task: Task) => {
    try {
      await taskService.update(task.id, { status: task.status === "DONE" ? "TODO" : "DONE" });
      toast.success(task.status === "DONE" ? "Task reopened" : "Task done");
      list.reload();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not update the task.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Follow-ups, deliveries and to-dos for you and your team."
        actions={
          <Button onClick={() => setDialogTask(null)}>
            <Plus /> New task
          </Button>
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void quickAdd();
        }}
        className="flex gap-2"
      >
        <Input
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder={
            view === "mine"
              ? "Add a task for yourself and press Enter"
              : "Add a task and press Enter"
          }
          aria-label="Quick add task"
          maxLength={200}
        />
        <Button type="submit" variant="secondary" disabled={!quickTitle.trim() || adding}>
          Add
        </Button>
      </form>

      <Tabs
        value={view}
        onValueChange={(v) => {
          setView(v as View);
          setPage(1);
        }}
      >
        <TabsList>
          <TabsTrigger value="mine">My tasks</TabsTrigger>
          <TabsTrigger value="open">All open</TabsTrigger>
          <TabsTrigger value="overdue">Overdue</TabsTrigger>
          <TabsTrigger value="done">Done</TabsTrigger>
        </TabsList>
      </Tabs>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="grid gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState icon={view === "overdue" ? SearchX : ListChecks} {...EMPTY[view]} />
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <ul className="grid gap-2">
            {tasks.map((task) => (
              <TaskListItem
                key={task.id}
                task={task}
                onOpen={setDialogTask}
                onToggleDone={toggleDone}
              />
            ))}
          </ul>
          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="tasks"
            />
          ) : null}
        </div>
      )}

      <TaskDialog
        task={dialogTask}
        members={members.data ?? []}
        onClose={closeDialog}
        onSaved={list.reload}
      />
    </div>
  );
}

export function TasksPageSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-9" />
      <div className="grid gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
