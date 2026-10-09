import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type { AppNotification, Task, TaskInput, TaskListParams, TaskSummary } from "@/types/task";

export const taskService = {
  list: (params: TaskListParams, signal?: AbortSignal) =>
    api.get<Paginated<Task>>(v1("/tasks"), { query: { ...params }, signal }),

  summary: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<TaskSummary>>(v1("/tasks/summary"), { signal })).data,

  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Task>>(v1(`/tasks/${id}`), { signal })).data,

  create: async (input: Partial<TaskInput> & { title: string }) =>
    (await api.post<ApiSuccess<Task>>(v1("/tasks"), input)).data,

  update: async (id: string, input: Partial<TaskInput>) =>
    (await api.patch<ApiSuccess<Task>>(v1(`/tasks/${id}`), input)).data,

  remove: async (id: string) => {
    await api.delete<ApiSuccess<null>>(v1(`/tasks/${id}`));
  },
};

export const notificationService = {
  list: (params: { unread_only?: boolean; page_size?: number }, signal?: AbortSignal) =>
    api.get<Paginated<AppNotification>>(v1("/notifications"), { query: params, signal }),

  /** Polled by the bell. Calling it also delivers task reminders that have come due. */
  unreadCount: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<{ count: number }>>(v1("/notifications/unread-count"), { signal }))
      .data.count,

  markRead: async (id: string) => {
    await api.post<ApiSuccess<AppNotification>>(v1(`/notifications/${id}/read`));
  },

  markAllRead: async () => {
    await api.post<ApiSuccess<null>>(v1("/notifications/read-all"));
  },
};
