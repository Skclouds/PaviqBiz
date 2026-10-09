import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "@/features/auth/components/login-form";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";
import type { SessionData } from "@/types/auth";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
}));

const session = (withOrg: boolean): SessionData => ({
  user: {
    id: "u1",
    email: "a@b.co",
    email_verified: true,
    full_name: "A B",
    created_at: "",
    locale: "en",
  },
  organization: withOrg
    ? {
        id: "o1",
        name: "Shop",
        role: "OWNER",
        permissions: [],
        subscription: null,
        suspended: false,
        suspension_reason: null,
      }
    : null,
  memberships: [],
  platform_role: null,
  platform_permissions: [],
});

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
}

beforeEach(() => {
  replace.mockReset();
  vi.restoreAllMocks();
});

describe("LoginForm", () => {
  it("validates before calling the API", async () => {
    const login = vi.spyOn(authService, "login");
    render(<LoginForm />);

    fill("not-an-email", "");

    expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByText("Enter your password")).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });

  it("goes to the dashboard after login", async () => {
    vi.spyOn(authService, "login").mockResolvedValue(session(true));
    render(<LoginForm />);

    fill("owner@example.com", "Sup3r-secret");

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("sends users without a business to onboarding", async () => {
    vi.spyOn(authService, "login").mockResolvedValue(session(false));
    render(<LoginForm />);

    fill("new@example.com", "Sup3r-secret");

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/onboarding"));
  });

  it("shows the server's error message", async () => {
    vi.spyOn(authService, "login").mockRejectedValue(
      new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password"),
    );
    render(<LoginForm />);

    fill("owner@example.com", "wrong-pass1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password");
    expect(replace).not.toHaveBeenCalled();
  });
});
