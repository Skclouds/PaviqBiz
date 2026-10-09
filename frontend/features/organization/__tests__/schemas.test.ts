import { describe, expect, it } from "vitest";

import { signupSchema } from "@/features/auth/schemas";
import { businessSchema, emptyBusiness } from "@/features/organization/schemas";

describe("signupSchema", () => {
  const base = { full_name: "Priya Sharma", email: "priya@example.com" };

  it("accepts a mixed password", () => {
    expect(signupSchema.safeParse({ ...base, password: "Sup3r-secret" }).success).toBe(true);
  });

  it.each(["short1", "onlyletters", "12345678"])("rejects %s", (password) => {
    expect(signupSchema.safeParse({ ...base, password }).success).toBe(false);
  });
});

describe("businessSchema", () => {
  it("accepts just a name", () => {
    expect(businessSchema.safeParse({ ...emptyBusiness, name: "Sharma Traders" }).success).toBe(
      true,
    );
  });

  it("upper-cases and validates GSTIN", () => {
    const result = businessSchema.safeParse({
      ...emptyBusiness,
      name: "Sharma Traders",
      gstin: "27aapfu0939f1zv",
    });
    expect(result.success && result.data.gstin).toBe("27AAPFU0939F1ZV");
    expect(businessSchema.safeParse({ ...emptyBusiness, name: "Shop", gstin: "123" }).success).toBe(
      false,
    );
  });

  it("validates phone numbers", () => {
    const parse = (phone: string) =>
      businessSchema.safeParse({ ...emptyBusiness, name: "Shop", phone }).success;
    expect(parse("+91 98765 43210")).toBe(true);
    expect(parse("call me")).toBe(false);
  });
});
