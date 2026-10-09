import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type {
  Expense,
  ExpenseCategory,
  ExpenseInput,
  ExpenseListParams,
  ExpenseSummary,
} from "@/types/expense";

/** Staff only ever receive the expenses they recorded themselves (enforced by the API). */
export const expenseService = {
  list: (params: ExpenseListParams, signal?: AbortSignal) =>
    api.get<Paginated<Expense>>(v1("/expenses"), { query: { ...params }, signal }),

  summary: async (
    params: { category_id?: string; date_from?: string; date_to?: string },
    signal?: AbortSignal,
  ) =>
    (await api.get<ApiSuccess<ExpenseSummary>>(v1("/expenses/summary"), { query: params, signal }))
      .data,

  create: async (input: ExpenseInput) =>
    (await api.post<ApiSuccess<Expense>>(v1("/expenses"), input)).data,

  update: async (id: string, input: Partial<ExpenseInput>) =>
    (await api.patch<ApiSuccess<Expense>>(v1(`/expenses/${id}`), input)).data,

  remove: async (id: string) => {
    await api.delete<ApiSuccess<null>>(v1(`/expenses/${id}`));
  },

  categories: async (signal?: AbortSignal, includeArchived = false) =>
    (
      await api.get<ApiSuccess<ExpenseCategory[]>>(v1("/expense-categories"), {
        query: { include_archived: includeArchived || undefined },
        signal,
      })
    ).data,

  createCategory: async (name: string) =>
    (await api.post<ApiSuccess<ExpenseCategory>>(v1("/expense-categories"), { name })).data,

  renameCategory: async (id: string, name: string) =>
    (await api.patch<ApiSuccess<ExpenseCategory>>(v1(`/expense-categories/${id}`), { name })).data,

  archiveCategory: async (id: string) =>
    (await api.delete<ApiSuccess<ExpenseCategory>>(v1(`/expense-categories/${id}`))).data,

  restoreCategory: async (id: string) =>
    (await api.post<ApiSuccess<ExpenseCategory>>(v1(`/expense-categories/${id}/restore`))).data,
};
