"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { AsyncCombobox } from "@/components/common/async-combobox";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITY_LABEL, STATUS_LABEL, joinLocal, splitLocal } from "@/features/tasks/constants";
import { applyApiErrors } from "@/lib/form-errors";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import { taskService } from "@/services/task-service";
import type { Member } from "@/types/auth";
import type { Task, TaskInput, TaskPriority, TaskStatus } from "@/types/task";
import { formatPhone } from "@/utils/phone";

const UNASSIGNED = "__none__";

const schema = z
  .object({
    title: z.string().trim().min(1, "Please enter what needs doing").max(200),
    description: z.string().trim().max(2000),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]),
    status: z.enum(["TODO", "IN_PROGRESS", "DONE"]),
    due_date: z.string(),
    assignee_id: z.string(),
    customer: z.object({ id: z.string(), label: z.string() }).nullable(),
    remind_date: z.string(),
    remind_time: z.string(),
  })
  .refine((v) => !v.remind_time || v.remind_date, {
    path: ["remind_date"],
    message: "Pick a date for the reminder",
  });

type Values = z.infer<typeof schema>;

function toValues(task: Task | null): Values {
  const remind = splitLocal(task?.remind_at ?? null);
  return {
    title: task?.title ?? "",
    description: task?.description ?? "",
    priority: task?.priority ?? "MEDIUM",
    status: task?.status ?? "TODO",
    due_date: task?.due_date ?? "",
    assignee_id: task?.assignee?.id ?? "",
    customer: task?.customer ? { id: task.customer.id, label: task.customer.name } : null,
    remind_date: remind.date,
    remind_time: remind.time,
  };
}

const searchCustomers = async (q: string, signal: AbortSignal) => {
  const page = await customerService.list(
    { q: q || undefined, sort: "name", page_size: 8 },
    signal,
  );
  return page.data.map((c) => ({
    id: c.id,
    label: c.name,
    description: formatPhone(c.phone) || undefined,
    value: c,
  }));
};

interface TaskDialogProps {
  /** The task to edit, or null to create one. Undefined = closed. */
  task: Task | null | undefined;
  members: Member[];
  onClose: () => void;
  onSaved: () => void;
}

export function TaskDialog({ task, members, onClose, onSaved }: TaskDialogProps) {
  const open = task !== undefined;
  const editing = Boolean(task);
  const readOnly = Boolean(task && !task.can_edit);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), values: toValues(task ?? null) });

  const close = useCallback(() => {
    setFormError(null);
    reset();
    onClose();
  }, [onClose, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const input: Partial<TaskInput> & { title: string } = {
      title: values.title,
      description: values.description || null,
      priority: values.priority as TaskPriority,
      status: values.status as TaskStatus,
      due_date: values.due_date || null,
      assignee_id: values.assignee_id || null,
      customer_id: values.customer?.id ?? null,
      remind_at: joinLocal(values.remind_date, values.remind_time),
    };
    if (task) {
      // Only send the reminder if it was changed (re-sending would re-arm or re-validate it).
      const original = splitLocal(task.remind_at);
      if (original.date === values.remind_date && original.time === values.remind_time) {
        delete input.remind_at;
      }
    }
    try {
      if (task) await taskService.update(task.id, input);
      else await taskService.create(input);
      toast.success(task ? "Task updated" : "Task added");
      onSaved();
      close();
    } catch (error) {
      if (error instanceof ApiError && Array.isArray(error.details)) {
        for (const d of error.details as { field: string }[]) {
          if (d.field === "remind_at") d.field = "remind_date";
          if (d.field === "customer_id") d.field = "customer";
        }
      }
      setFormError(
        applyApiErrors(error, setError, [
          "title",
          "description",
          "priority",
          "status",
          "due_date",
          "assignee_id",
          "customer",
          "remind_date",
        ]),
      );
    }
  });

  const remove = async () => {
    if (!task) return;
    try {
      await taskService.remove(task.id);
      toast.success("Task deleted");
      onSaved();
      close();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not delete the task.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? (readOnly ? "Task" : "Edit task") : "New task"}</DialogTitle>
            <DialogDescription>
              {readOnly
                ? "Only the person who created this task, the person it's assigned to, or an owner can change it."
                : task?.created_by
                  ? `Added by ${task.created_by.full_name}`
                  : "Assign it, set a due date, and get a reminder."}
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />

          <fieldset disabled={readOnly} className="grid gap-4">
            <FormField
              id="task-title"
              label="What needs doing?"
              required
              error={errors.title?.message}
            >
              <Input
                id="task-title"
                autoFocus={!editing}
                {...fieldAria("task-title", errors.title?.message)}
                {...register("title")}
              />
            </FormField>
            <FormField id="task-description" label="Notes">
              <Textarea id="task-description" rows={2} {...register("description")} />
            </FormField>

            <div className="grid grid-cols-2 gap-4">
              <FormField id="task-priority" label="Priority">
                <Controller
                  control={control}
                  name="priority"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} disabled={readOnly}>
                      <SelectTrigger id="task-priority" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
                          <SelectItem key={p} value={p}>
                            {PRIORITY_LABEL[p]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField id="task-status" label="Status">
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} disabled={readOnly}>
                      <SelectTrigger id="task-status" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
                          <SelectItem key={s} value={s}>
                            {STATUS_LABEL[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FormField id="task-assignee" label="Assigned to" error={errors.assignee_id?.message}>
                <Controller
                  control={control}
                  name="assignee_id"
                  render={({ field }) => (
                    <Select
                      value={field.value || UNASSIGNED}
                      onValueChange={(v) => field.onChange(v === UNASSIGNED ? "" : v)}
                      disabled={readOnly}
                    >
                      <SelectTrigger id="task-assignee" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNASSIGNED}>Nobody yet</SelectItem>
                        {members.map((m) => (
                          <SelectItem key={m.user_id} value={m.user_id}>
                            {m.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
              <FormField id="task-due" label="Due date" error={errors.due_date?.message}>
                <Input id="task-due" type="date" {...register("due_date")} />
              </FormField>
            </div>

            <FormField id="task-customer" label="About a customer" error={errors.customer?.message}>
              <Controller
                control={control}
                name="customer"
                render={({ field }) => (
                  <AsyncCombobox
                    id="task-customer"
                    selected={field.value}
                    onSelect={(o) => field.onChange(o ? { id: o.id, label: o.label } : null)}
                    search={searchCustomers}
                    placeholder="Optional"
                    searchPlaceholder="Search customers…"
                    emptyText="No customers found"
                    clearable
                    disabled={readOnly}
                  />
                )}
              />
            </FormField>

            <div className="grid grid-cols-2 gap-4">
              <FormField
                id="task-remind-date"
                label="Remind on"
                error={errors.remind_date?.message}
                hint={task?.reminded_at ? "Reminder sent" : undefined}
              >
                <Input
                  id="task-remind-date"
                  type="date"
                  {...fieldAria("task-remind-date", errors.remind_date?.message)}
                  {...register("remind_date")}
                />
              </FormField>
              <FormField id="task-remind-time" label="at">
                <Input id="task-remind-time" type="time" {...register("remind_time")} />
              </FormField>
            </div>
          </fieldset>

          <DialogFooter className="sm:justify-between">
            {task?.can_delete ? (
              <ConfirmDialog
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 /> Delete
                  </Button>
                }
                title="Delete this task?"
                description={task.title}
                confirmLabel="Delete"
                destructive
                onConfirm={remove}
              />
            ) : (
              <span />
            )}
            {readOnly ? (
              <Button type="button" variant="outline" onClick={close}>
                Close
              </Button>
            ) : (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : null}
                {editing ? "Save changes" : "Add task"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
