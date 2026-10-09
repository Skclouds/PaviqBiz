import { describe, expect, it } from "vitest";

import { formatPhone, whatsappHref } from "@/utils/phone";

describe("formatPhone", () => {
  it("groups Indian mobile numbers", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
  });

  it("leaves other numbers as stored", () => {
    expect(formatPhone("+442079460958")).toBe("+442079460958");
    expect(formatPhone("2612345")).toBe("2612345");
    expect(formatPhone(null)).toBe("");
  });
});

describe("whatsappHref", () => {
  it("builds a wa.me link for international numbers", () => {
    expect(whatsappHref("+919876543210")).toBe("https://wa.me/919876543210");
  });

  it("returns null for local numbers without a country code", () => {
    expect(whatsappHref("2612345")).toBeNull();
  });
});
