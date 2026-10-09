import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MessagingSettingsPanel } from "@/features/messaging/components/messaging-settings";
import { SendMessageDialog } from "@/features/messaging/components/send-message-dialog";
import { messagingService } from "@/services/messaging-service";
import type { MessagePreview, MessagingSettings } from "@/types/messaging";

afterEach(() => vi.restoreAllMocks());

const preview: MessagePreview = {
  options: [
    {
      channel: "WHATSAPP",
      available: false,
      reason: "Record the customer's agreement to WhatsApp messages first.",
      to: "+919876543210",
      template_name: null,
      estimated_cost: "0.115",
    },
    {
      channel: "EMAIL",
      available: true,
      reason: null,
      to: "ravi@example.com",
      template_name: null,
      estimated_cost: null,
    },
  ],
  subject: "Invoice S-0001 from Sharma Traders",
  email_text: "Hello Ravi Kumar,\n\nPlease find attached invoice S-0001.",
  whatsapp_text: "Hello Ravi Kumar, here is invoice S-0001 from Sharma Traders for ₹1,000.",
  attachment: "Invoice-S-0001.pdf",
  monthly_limit: 500,
  whatsapp_counted: 12,
};

const target = { customer_id: "c1", kind: "INVOICE" as const, sale_id: "s1" };

describe("SendMessageDialog", () => {
  it("explains unavailable channels and sends by the available one", async () => {
    const getPreview = vi.spyOn(messagingService, "preview").mockResolvedValue(preview);
    const send = vi.spyOn(messagingService, "send").mockResolvedValue({} as never);
    render(
      <SendMessageDialog
        target={target}
        customerName="Ravi Kumar"
        trigger={<button>Send</button>}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText(/agreement to WhatsApp messages first/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /WhatsApp/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Email/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Subject: Invoice S-0001 from Sharma Traders")).toBeInTheDocument();
    expect(screen.getByText("Invoice-S-0001.pdf")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send by Email" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith({ ...target, channel: "EMAIL" }));
    expect(getPreview).toHaveBeenCalledTimes(1); // not refetched on every render
  });

  it("shows the WhatsApp text, cost and monthly count", async () => {
    vi.spyOn(messagingService, "preview").mockResolvedValue({
      ...preview,
      options: [{ ...preview.options[0], available: true, reason: null }, preview.options[1]],
    });
    render(
      <SendMessageDialog
        target={target}
        customerName="Ravi Kumar"
        trigger={<button>Send</button>}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/here is invoice S-0001/)).toBeInTheDocument();
    expect(screen.getByText(/12 of 500 this month/)).toBeInTheDocument();
    expect(screen.getByText(/about ₹0\.12 for this message/)).toBeInTheDocument();
  });
});

const settings: MessagingSettings = {
  provider_mode: "fake",
  whatsapp_enabled: false,
  phone_number_id: "1055",
  waba_id: null,
  display_phone_number: null,
  verified_name: null,
  has_access_token: true,
  has_app_secret: false,
  webhook_url: "https://app.example.com/api/v1/webhooks/whatsapp/key123",
  verify_token: "verify-abc",
  last_webhook_at: null,
  connection_checked_at: null,
  templates: {
    INVOICE: "paviqbiz_invoice",
    RECEIPT: "paviqbiz_receipt",
    STATEMENT: "paviqbiz_statement",
    REMINDER: "paviqbiz_payment_reminder",
  },
  template_language: "en",
  template_bodies: {
    INVOICE: "Hello {{1}}, here is invoice {{2}}",
    RECEIPT: "Hello {{1}}, we have received {{2}}",
    STATEMENT: "Hello {{1}}, statement",
    REMINDER: "Hello {{1}}, reminder",
  },
  template_has_document: { INVOICE: true, RECEIPT: true, STATEMENT: true, REMINDER: false },
  cost_per_message: null,
  monthly_limit: null,
  email_enabled: true,
  email_reply_to: "accounts@example.com",
};

describe("MessagingSettingsPanel", () => {
  it("never shows saved secrets and only sends the ones typed in", async () => {
    vi.spyOn(messagingService, "settings").mockResolvedValue(settings);
    const update = vi.spyOn(messagingService, "updateSettings").mockResolvedValue(settings);
    render(<MessagingSettingsPanel />);

    expect(await screen.findByText(/Test mode/)).toBeInTheDocument();
    expect(screen.getByLabelText("Access token")).toHaveValue("");
    expect(screen.getByText("Saved. Leave empty to keep it.")).toBeInTheDocument();
    expect(screen.getByDisplayValue(settings.webhook_url)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("App secret"), { target: { value: "s3cret" } });
    fireEvent.click(screen.getByRole("button", { name: /Save details/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        phone_number_id: "1055",
        waba_id: "",
        app_secret: "s3cret",
      }),
    );
  });
});
