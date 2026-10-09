import { describe, expect, it } from "vitest";

import { formatDate, formatINR, formatINRCompact, initials } from "@/utils/format";

describe("formatINR", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
    expect(formatINR(12345678.5)).toBe("₹1,23,45,678.5");
  });

  it("formats zero", () => {
    expect(formatINR(0)).toBe("₹0");
  });
});

describe("formatINRCompact", () => {
  it("abbreviates lakhs", () => {
    expect(formatINRCompact(1250000)).toBe("₹12.5L");
  });
});

describe("formatDate", () => {
  it("formats ISO strings", () => {
    expect(formatDate("2026-10-08T00:00:00Z")).toMatch(/0[78] Oct 2026/);
  });

  it("returns a dash for empty or invalid input", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
  });
});

describe("initials", () => {
  it("takes the first two words", () => {
    expect(initials("Gupta Kirana Store")).toBe("GK");
    expect(initials("  priya ")).toBe("P");
  });
});
