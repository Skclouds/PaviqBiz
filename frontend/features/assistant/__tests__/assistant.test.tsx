import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnswerText } from "@/features/assistant/answer-text";
import { AssistantView } from "@/features/assistant/components/assistant-view";
import { ApiError } from "@/services/api-client";
import { assistantService } from "@/services/assistant-service";
import type { AskResult, AssistantStatus } from "@/types/assistant";

let permissions: string[] = ["assistant:use", "billing:manage"];
let search = new URLSearchParams();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => search,
}));
vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({ can: (p: string) => permissions.includes(p) }),
}));

const ready: AssistantStatus = {
  available: true,
  reason: "ok",
  questions_used: 3,
  questions_limit: 200,
  areas: ["Business overview", "Collections", "Tasks"],
};

const now = "2026-10-10T10:00:00Z";
const answer: AskResult = {
  conversation: { id: "c1", title: "Pending?", created_at: now, updated_at: now },
  question: { id: "m1", role: "USER", content: "Who owes me?", sources: [], actions: [], created_at: now },
  answer: {
    id: "m2",
    role: "ASSISTANT",
    content: "You have **₹4,500** pending.\n\n- Amit Hardware: ₹4,500 (overdue)",
    sources: [{ tool: "collections", label: "Collections", period: "As of 10 Oct 2026" }],
    actions: [
      {
        id: "a1", kind: "CREATE_TASK", summary: "Create the task “Call Amit” assigned to you.",
        status: "PROPOSED", result: null, error: null, created_at: now, decided_at: null,
      },
    ],
    created_at: now,
  },
}; // prettier-ignore

beforeEach(() => {
  permissions = ["assistant:use", "billing:manage"];
  search = new URLSearchParams();
  vi.spyOn(assistantService, "conversations").mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe("AssistantView", () => {
  it("explains when the assistant is switched off and disables asking", async () => {
    vi.spyOn(assistantService, "status").mockResolvedValue({
      ...ready,
      available: false,
      reason: "not_configured",
    });
    render(<AssistantView />);
    expect(await screen.findByText(/isn't switched on for PaviqBiz yet/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your question")).toBeDisabled();
  });

  it("tells staff to ask the owner when the plan doesn't include it", async () => {
    permissions = ["assistant:use"];
    vi.spyOn(assistantService, "status").mockResolvedValue({
      ...ready,
      available: false,
      reason: "not_in_plan",
    });
    render(<AssistantView />);
    expect(await screen.findByText(/Ask the owner/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See plans" })).not.toBeInTheDocument();
  });

  it("asks, shows the answer with its sources, and confirms the proposed task", async () => {
    vi.spyOn(assistantService, "status").mockResolvedValue(ready);
    const ask = vi.spyOn(assistantService, "ask").mockResolvedValue(answer);
    const confirm = vi.spyOn(assistantService, "confirm").mockResolvedValue({
      ...answer.answer.actions[0],
      status: "CONFIRMED",
      result: { task_id: "t1", title: "Call Amit", link: "/tasks?task=t1" },
    });
    render(<AssistantView />);

    expect(
      await screen.findByText(/I can look at: Business overview, Collections, Tasks/),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 of 200 questions used/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Who owes me?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("₹4,500", { selector: "strong" })).toBeInTheDocument();
    expect(ask).toHaveBeenCalledWith("Who owes me?", null);
    expect(screen.getByText("Collections · As of 10 Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Nothing happens until you confirm.")).toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/assistant?c=c1", { scroll: false });

    fireEvent.click(screen.getByRole("button", { name: "Confirm and create" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("link", { name: "Open task" })).toHaveAttribute(
      "href",
      "/tasks?task=t1",
    );
  });

  it("keeps the question and explains when the assistant is unavailable", async () => {
    vi.spyOn(assistantService, "status").mockResolvedValue(ready);
    vi.spyOn(assistantService, "ask").mockRejectedValue(
      new ApiError(503, "ASSISTANT_UNAVAILABLE", "The assistant can't answer right now."),
    );
    render(<AssistantView />);
    const box = await screen.findByLabelText("Your question");
    fireEvent.change(box, { target: { value: "Sales last month?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("The assistant can't answer right now.")).toBeInTheDocument();
    expect(screen.getByLabelText("Your question")).toHaveValue("Sales last month?");
  });

  it("starts with a question passed from another page", async () => {
    search = new URLSearchParams({ q: "Summarise Amit's account" });
    vi.spyOn(assistantService, "status").mockResolvedValue(ready);
    render(<AssistantView />);
    expect(await screen.findByLabelText("Your question")).toHaveValue("Summarise Amit's account");
  });
});

describe("AnswerText", () => {
  it("renders bullets and bold, and never HTML", () => {
    const { container } = render(
      <AnswerText text={"Top **three**:\n\n- Rice\n- Sugar\n\n<img src=x onerror=alert(1)>"} />,
    );
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("three");
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
