import { describe, expect, it } from "vitest";

import { calculateLine, paiseToString, parseScaled, sumLines } from "@/utils/money";

const line = (quantity: string, unitPrice: string, discount = "0", taxRate = "0") =>
  calculateLine({ quantity, unitPrice, discount, taxRate });

describe("parseScaled", () => {
  it("scales decimals exactly", () => {
    expect(parseScaled("12.5", 2)).toBe(1250n);
    expect(parseScaled("0.125", 3)).toBe(125n);
    expect(parseScaled("7", 2)).toBe(700n);
  });

  it("rejects bad input and too many decimals", () => {
    expect(parseScaled("1.999", 2)).toBeNull();
    expect(parseScaled("-1", 2)).toBeNull();
    expect(parseScaled("abc", 2)).toBeNull();
    expect(parseScaled("", 2)).toBeNull();
  });
});

// The same cases as backend/tests/test_money.py: preview and server must agree to the paisa.
describe("calculateLine (parity with the backend)", () => {
  it("charges GST after the discount", () => {
    const result = line("2", "499.50", "99", "18");
    expect(result).toEqual({
      gross: 99900n,
      discount: 9900n,
      taxable: 90000n,
      tax: 16200n,
      total: 106200n,
    });
  });

  it("rounds each amount half-up to the paisa", () => {
    const result = line("1.333", "33.33", "0", "5");
    expect(result && paiseToString(result.gross)).toBe("44.43");
    expect(result && paiseToString(result.tax)).toBe("2.22");
    expect(result && paiseToString(result.total)).toBe("46.65");
  });

  it("returns null for a discount bigger than the line", () => {
    expect(line("1", "10", "10.01")).toBeNull();
  });
});

describe("sumLines", () => {
  it("adds rounded lines and skips invalid ones", () => {
    const totals = sumLines([line("10", "120", "100", "18"), line("1", "50"), null]);
    expect(paiseToString(totals.subtotal)).toBe("1250.00");
    expect(paiseToString(totals.discount)).toBe("100.00");
    expect(paiseToString(totals.tax)).toBe("198.00");
    expect(paiseToString(totals.total)).toBe("1348.00");
  });
});
