import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  PromiseDialog,
  ReminderDialog,
} from "@/features/collections/components/collection-dialogs";
import { whatsappMessageHref } from "@/features/collections/constants";
import { describeActivity } from "@/features/activity/describe";
import { collectionService } from "@/services/collection-service";
import type { ActivityEntry } from "@/types/auth";
import type { Reminder } from "@/types/collection";

afterEach(() => vi.restoreAllMocks());

const customer = { id: "c1", name: "Ravi Kumar" };
const reminder: Reminder = {
  tone: "friendly",
  message: "Namaste Ravi Kumar,\n\n₹1,200 is pending & due.",
  phone: "+919876543210",
  whatsapp_number: "919876543210",
  outstanding: "1200.00",
  overdue: "900.00",
};

describe("ReminderDialog", () => {
  it("prepares an editable message and opens WhatsApp with it", async () => {
    vi.spyOn(collectionService, "reminder").mockResolvedValue(reminder);
    render(<ReminderDialog customer={customer} trigger={<button>Remind</button>} />);
    fireEvent.click(screen.getByRole("button", { name: "Remind" }));

    const text = await screen.findByLabelText("Message");
    expect(text).toHaveValue(reminder.message);
    fireEvent.change(text, { target: { value: "Hello Ravi, ₹1,200 please." } });

    const link = screen.getByRole("link", { name: /Open in WhatsApp/ });
    expect(link).toHaveAttribute(
      "href",
      "https://wa.me/919876543210?text=Hello%20Ravi%2C%20%E2%82%B91%2C200%20please.",
    );
    expect(screen.getByText(/doesn.t send it for you/)).toBeInTheDocument();
  });

  it("logs the reminder only when marked as sent", async () => {
    vi.spyOn(collectionService, "reminder").mockResolvedValue(reminder);
    const followUp = vi.spyOn(collectionService, "followUp").mockResolvedValue({
      id: "f1",
      kind: "WHATSAPP",
      note: null,
      created_by_name: null,
      created_at: "2026-10-09T10:00:00Z",
    });
    const onSent = vi.fn();
    render(
      <ReminderDialog customer={customer} trigger={<button>Remind</button>} onSent={onSent} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remind" }));
    await screen.findByLabelText("Message");
    expect(followUp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Mark as sent/ }));
    await waitFor(() =>
      expect(followUp).toHaveBeenCalledWith("c1", {
        kind: "WHATSAPP",
        note: "Payment reminder sent (friendly)",
      }),
    );
    expect(onSent).toHaveBeenCalled();
  });

  it("explains when WhatsApp can't be opened", async () => {
    vi.spyOn(collectionService, "reminder").mockResolvedValue({
      ...reminder,
      phone: null,
      whatsapp_number: null,
    });
    render(<ReminderDialog customer={customer} trigger={<button>Remind</button>} />);
    fireEvent.click(screen.getByRole("button", { name: "Remind" }));
    expect(await screen.findByText(/No phone number saved/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /WhatsApp/ })).not.toBeInTheDocument();
  });
});

describe("PromiseDialog", () => {
  it("won't accept more than is owed, and sends the promise", async () => {
    const save = vi.spyOn(collectionService, "promise").mockResolvedValue({} as never);
    const onSaved = vi.fn();
    render(
      <PromiseDialog
        customer={customer}
        owed="1200.00"
        suggested="900.00"
        trigger={<button>Promise</button>}
        onSaved={onSaved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Promise" }));
    const amount = screen.getByLabelText(/^Amount/);
    expect(amount).toHaveValue("900.00"); // the overdue part

    fireEvent.change(amount, { target: { value: "5000" } });
    fireEvent.change(screen.getByLabelText(/Will pay by/), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save promise" }));
    expect(await screen.findByText(/More than they owe/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();

    fireEvent.change(amount, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save promise" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith("c1", { amount: "500", promised_date: "2099-01-01" }),
    );
    expect(onSaved).toHaveBeenCalled();
  });
});

describe("collections helpers", () => {
  it("encodes WhatsApp messages", () => {
    expect(whatsappMessageHref("919876543210", "A & B\nC")).toBe(
      "https://wa.me/919876543210?text=A%20%26%20B%0AC",
    );
  });

  it("describes collection activity", () => {
    const entry = (action: string, details: Record<string, unknown>): ActivityEntry =>
      ({ id: "a", action, details, actor_name: "Priya", created_at: "" }) as ActivityEntry;
    expect(
      describeActivity(entry("promise.created", { amount: "5000", promised_date: "2026-10-20" })),
    ).toMatch(/^Priya recorded a promise to pay of ₹5,000 by /);
    expect(describeActivity(entry("collection.followup", { kind: "CALL" }))).toBe(
      "Priya logged a follow-up (Call)",
    );
  });
});
