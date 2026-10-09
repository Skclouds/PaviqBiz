import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TaskDialog } from "@/features/tasks/components/task-dialog";
import { TaskListItem } from "@/features/tasks/components/task-list-item";
import { joinLocal, splitLocal } from "@/features/tasks/constants";
import type { Task } from "@/types/task";

const base: Task = {
  id: "t1",
  title: "Collect payment from Sharma Traders",
  description: null,
  status: "TODO",
  priority: "HIGH",
  due_date: "2026-01-02",
  is_overdue: true,
  assignee: { id: "u2", full_name: "Anil Kumar" },
  customer: { id: "c1", name: "Sharma Traders" },
  remind_at: null,
  reminded_at: null,
  completed_at: null,
  created_by: { id: "u1", full_name: "Priya Sharma" },
  created_at: "2026-01-01T10:00:00Z",
  updated_at: "2026-01-01T10:00:00Z",
  can_edit: true,
  can_delete: false,
};

describe("reminder time helpers", () => {
  it("round-trips local date and time through an ISO timestamp", () => {
    const iso = joinLocal("2026-11-05", "18:30");
    expect(iso).toMatch(/Z$/); // always sent with a timezone
    expect(splitLocal(iso)).toEqual({ date: "2026-11-05", time: "18:30" });
  });

  it("defaults the time and handles empty values", () => {
    expect(splitLocal(joinLocal("2026-11-05", ""))).toEqual({ date: "2026-11-05", time: "09:00" });
    expect(joinLocal("", "10:00")).toBeNull();
    expect(splitLocal(null)).toEqual({ date: "", time: "" });
  });
});

describe("TaskListItem", () => {
  it("flags overdue tasks and shows who and what", () => {
    render(<TaskListItem task={base} onOpen={vi.fn()} onToggleDone={vi.fn()} />);
    expect(screen.getByText(/Overdue ·/)).toBeInTheDocument();
    expect(screen.getByText("Anil Kumar")).toBeInTheDocument();
    expect(screen.getByText("Sharma Traders")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("toggles done, but only when allowed", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <TaskListItem task={base} onOpen={vi.fn()} onToggleDone={onToggle} />,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onToggle).toHaveBeenCalledWith(base);

    rerender(
      <TaskListItem task={{ ...base, can_edit: false }} onOpen={vi.fn()} onToggleDone={onToggle} />,
    );
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });
});

describe("TaskDialog", () => {
  it("is read-only for tasks the user can't change", () => {
    render(
      <TaskDialog
        task={{ ...base, can_edit: false }}
        members={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/What needs doing/)).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
    expect(screen.getByText(/Only the person who created this task/)).toBeInTheDocument();
  });
});
