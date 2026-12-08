import { describe, expect, it, vi } from "vitest";

import { applyApiErrors, safeNextPath } from "@/lib/form-errors";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/services/api-client";

describe("safeNextPath", () => {
  it.each([
    ["/settings", "/settings"],
    ["/dashboard?tab=team", "/dashboard?tab=team"],
    [null, "/dashboard"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["javascript:alert(1)", "/dashboard"],
    ["/\t/evil.example", "/dashboard"],
    ["/\n/evil.example", "/dashboard"],
    ["/%5Cevil.example", "/%5Cevil.example"],
    ["/invite#token=abc", "/invite#token=abc"],
  ])("%s → %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe("applyApiErrors", () => {
  it("attaches validation errors to known fields", () => {
    const setError = vi.fn();
    const error = new ApiError(422, "VALIDATION_ERROR", "Some fields are invalid", [
      { field: "email", message: "Bad email" },
    ]);

    const formMessage = applyApiErrors(error, setError, ["email", "password"]);

    expect(setError).toHaveBeenCalledWith("email", { type: "server", message: "Bad email" });
    expect(formMessage).toBeNull();
  });

  it("returns the API message for non-field errors", () => {
    const error = new ApiError(409, "EMAIL_ALREADY_REGISTERED", "Already exists");
    expect(applyApiErrors(error, vi.fn(), ["email"])).toBe("Already exists");
  });

  it("returns a generic message for unknown errors", () => {
    expect(applyApiErrors(new Error("boom"), vi.fn(), ["email"])).toBe(GENERIC_ERROR_MESSAGE);
  });
});
