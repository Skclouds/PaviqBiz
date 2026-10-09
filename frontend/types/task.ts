/** Mirrors backend/app/schemas/task.py and notification.py. */

export type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type TaskPriority = "LOW" | "MEDIUM" | "HIGH";

export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  is_overdue: boolean;
  assignee: { id: string; full_name: string } | null;
  customer: { id: string; name: string } | null;
  remind_at: string | null;
  reminded_at: string | null;
  completed_at: string | null;
  created_by: { id: string; full_name: string } | null;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface TaskInput {
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  due_date: string | null;
  assignee_id: string | null;
  customer_id: string | null;
  remind_at: string | null;
}

export interface TaskListParams {
  q?: string;
  status?: "open" | "done" | "all";
  assignee?: "me" | "unassigned" | string;
  priority?: TaskPriority;
  due?: "overdue" | "today" | "week" | "none";
  customer_id?: string;
  sort?: "due_date" | "-created_at" | "priority";
  page?: number;
  page_size?: number;
}

export interface TaskSummary {
  open: number;
  overdue: number;
  due_today: number;
  mine_open: number;
  mine_overdue: number;
  mine_due_today: number;
}

export interface AppNotification {
  id: string;
  kind: "TASK_ASSIGNED" | "TASK_REMINDER" | "LOW_STOCK" | "PROMISE_DUE" | "PROMISE_BROKEN";
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  is_read: boolean;
  created_at: string;
}
