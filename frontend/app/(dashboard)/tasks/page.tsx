import type { Metadata } from "next";
import { Suspense } from "react";

import { TasksPageSkeleton, TasksView } from "@/features/tasks/components/tasks-view";

export const metadata: Metadata = { title: "Tasks" };

// Reads ?task=<id> (links from notifications), which isn't known at build time.
export default function TasksPage() {
  return (
    <Suspense fallback={<TasksPageSkeleton />}>
      <TasksView />
    </Suspense>
  );
}
