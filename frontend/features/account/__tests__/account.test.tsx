import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ForgotPasswordForm } from "@/features/account/components/forgot-password-form";
import { InvitationView } from "@/features/account/components/invitation-view";
import { ResetPasswordForm } from "@/features/account/components/reset-password-form";
import { VerifyEmailView } from "@/features/account/components/verify-email-view";
import { InviteMemberDialog } from "@/features/organization/components/invite-member-dialog";
import { readLinkToken, resetLinkTokenCache } from "@/lib/link-token";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";
import { invitationService } from "@/services/invitation-service";
import type { Invitation, InvitationPreview, SessionData } from "@/types/auth";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function openLink(path: string, token: string | null) {
  window.history.replaceState(null, "", token ? `${path}#token=${token}` : path);
  resetLinkTokenCache();
}

const TOKEN = "t".repeat(43);

beforeEach(() => {
  vi.restoreAllMocks();
  Object.values(toast).forEach((fn) => fn.mockClear());
  Object.values(router).forEach((fn) => fn.mockClear());
});
afterEach(() => openLink("/", null));

describe("link tokens", () => {
  it("are read from the fragment once, then removed from the address bar", () => {
    openLink("/reset-password", TOKEN);
    expect(readLinkToken()).toBe(TOKEN);
    expect(window.location.hash).toBe("");
    expect(readLinkToken()).toBe(TOKEN); // still known on re-render
  });
});

describe("ForgotPasswordForm", () => {
  it("shows the server's neutral answer", async () => {
    vi.spyOn(authService, "forgotPassword").mockResolvedValue(
      "If there's a PaviqBiz account for a@b.co, we've sent a link to reset the password.",
    );
    render(<ForgotPasswordForm />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.co" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Check your email")).toBeInTheDocument();
    expect(screen.getByText(/If there's a PaviqBiz account for a@b.co/)).toBeInTheDocument();
  });
});

describe("ResetPasswordForm", () => {
  it("checks the two passwords match, then resets", async () => {
    openLink("/reset-password", TOKEN);
    const reset = vi
      .spyOn(authService, "resetPassword")
      .mockResolvedValue("Your password has been changed. Log in with your new password.");
    render(<ResetPasswordForm />);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "N3w-pass!" } });
    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "different1" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("The passwords don't match")).toBeInTheDocument();
    expect(reset).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "N3w-pass!" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    expect(reset).toHaveBeenCalledWith(TOKEN, "N3w-pass!");
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
  });

  it("explains an expired link and offers a new one", async () => {
    openLink("/reset-password", TOKEN);
    vi.spyOn(authService, "resetPassword").mockRejectedValue(
      new ApiError(400, "LINK_EXPIRED", "This link has expired. Ask for a new one."),
    );
    render(<ResetPasswordForm />);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "N3w-pass!" } });
    fireEvent.change(screen.getByLabelText("Type it again"), { target: { value: "N3w-pass!" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(
      await screen.findByText("This link has expired. Ask for a new one."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("says when the link is incomplete", () => {
    openLink("/reset-password", null);
    render(<ResetPasswordForm />);
    expect(screen.getByText("Link incomplete")).toBeInTheDocument();
  });
});

describe("VerifyEmailView", () => {
  it("confirms with exactly one request, even in StrictMode", async () => {
    openLink("/verify-email", TOKEN);
    const verify = vi
      .spyOn(authService, "verifyEmail")
      .mockResolvedValue("Thanks, your email is confirmed.");
    render(
      <StrictMode>
        <VerifyEmailView />
      </StrictMode>,
    );
    expect(await screen.findByText("Email confirmed")).toBeInTheDocument();
    expect(verify).toHaveBeenCalledTimes(1);
  });
});

const preview: InvitationPreview = {
  organization_name: "Sharma Traders",
  invited_by_name: "Priya Sharma",
  email: "anil@example.com",
  role: "STAFF",
  account_exists: false,
  expires_at: "2026-10-16T10:00:00Z",
};
const signedIn = (email: string): SessionData => ({
  user: { id: "u1", email, email_verified: true, full_name: "Anil", created_at: "", locale: "en" },
  organization: null,
  memberships: [],
  platform_role: null,
  platform_permissions: [],
});

describe("InvitationView", () => {
  it("lets a new person create their account and join", async () => {
    openLink("/invite", TOKEN);
    vi.spyOn(invitationService, "preview").mockResolvedValue(preview);
    vi.spyOn(authService, "me").mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "x"));
    const accept = vi.spyOn(invitationService, "accept").mockResolvedValue({
      data: signedIn("anil@example.com"),
      message: "Welcome to Sharma Traders!",
    });
    render(<InvitationView />);

    expect(await screen.findByText("Join Sharma Traders")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("anil@example.com");
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Anil Kumar" } });
    fireEvent.change(screen.getByLabelText("Choose a password"), { target: { value: "Sup3r-pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/dashboard"));
    expect(accept).toHaveBeenCalledWith(TOKEN, { full_name: "Anil Kumar", password: "Sup3r-pw" });
    expect(toast.success).toHaveBeenCalledWith("Welcome to Sharma Traders!");
  });

  it("sends people with an account to log in, then back to the invitation", async () => {
    openLink("/invite", TOKEN);
    vi.spyOn(invitationService, "preview").mockResolvedValue({ ...preview, account_exists: true });
    vi.spyOn(authService, "me").mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "x"));
    render(<InvitationView />);
    const link = await screen.findByRole("link", { name: "Log in to accept" });
    expect(link).toHaveAttribute(
      "href",
      `/login?next=${encodeURIComponent(`/invite#token=${TOKEN}`)}`,
    );
  });

  it("joins with one click when signed in as the invited email", async () => {
    openLink("/invite", TOKEN);
    vi.spyOn(invitationService, "preview").mockResolvedValue({ ...preview, account_exists: true });
    vi.spyOn(authService, "me").mockResolvedValue(signedIn("anil@example.com"));
    render(<InvitationView />);
    expect(await screen.findByRole("button", { name: "Join Sharma Traders" })).toBeInTheDocument();
  });

  it("warns when signed in as someone else", async () => {
    openLink("/invite", TOKEN);
    vi.spyOn(invitationService, "preview").mockResolvedValue(preview);
    vi.spyOn(authService, "me").mockResolvedValue(signedIn("ravi@example.com"));
    render(<InvitationView />);
    expect(await screen.findByText(/signed in as/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out and continue" })).toBeInTheDocument();
  });

  it("explains a used invitation", async () => {
    openLink("/invite", TOKEN);
    vi.spyOn(invitationService, "preview").mockRejectedValue(
      new ApiError(400, "LINK_USED", "This link has already been used."),
    );
    vi.spyOn(authService, "me").mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "x"));
    render(<InvitationView />);
    expect(await screen.findByText("Can't open this invitation")).toBeInTheDocument();
    expect(
      screen.getByText(/already been used. Ask the person who invited you/),
    ).toBeInTheDocument();
  });
});

describe("InviteMemberDialog", () => {
  const invitation: Invitation = {
    id: "i1",
    email: "anil@example.com",
    role: "STAFF",
    status: "PENDING",
    invited_by_name: "Priya",
    created_at: "",
    expires_at: "",
    last_sent_at: null,
    email_status: "FAILED",
  };

  it("never claims an email was sent when it wasn't", async () => {
    vi.spyOn(invitationService, "create").mockResolvedValue({
      data: invitation,
      message: "Invitation saved, but we couldn't email anil@example.com just now.",
    });
    const onInvited = vi.fn();
    render(<InviteMemberDialog onInvited={onInvited} />);
    fireEvent.click(screen.getByRole("button", { name: /Invite member/ }));
    fireEvent.change(await screen.findByLabelText("Email"), {
      target: { value: "anil@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    await waitFor(() => expect(onInvited).toHaveBeenCalled());
    expect(toast.warning).toHaveBeenCalledWith(
      "Invitation saved, but we couldn't email anil@example.com just now.",
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("asks unconfirmed owners to confirm their email first", async () => {
    render(<InviteMemberDialog onInvited={vi.fn()} disabledReason="Confirm a@b.co first." />);
    fireEvent.click(screen.getByRole("button", { name: /Invite member/ }));
    expect(await screen.findByText("Confirm your email first")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send invitation" })).toBeNull();
  });
});
