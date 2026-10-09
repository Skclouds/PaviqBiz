import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LoginForm } from "@/features/auth/components/login-form";
import { en } from "@/lib/i18n/messages/en";
import { hi } from "@/lib/i18n/messages/hi";
import { mr } from "@/lib/i18n/messages/mr";
import { msg, translateMessage } from "@/lib/i18n/messages-in-schemas";
import { resetLocaleStore, setLocale } from "@/lib/i18n/store";
import { format, lookup, type MessageTree } from "@/lib/i18n/translate";
import { formatDate, formatINR } from "@/utils/format";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => {
  document.cookie = "pb_locale=; path=/; max-age=0";
  resetLocaleStore();
});

function leaves(tree: MessageTree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") return [[path, value]];
    if ("one" in value && "other" in value && typeof value.one === "string") {
      return [
        [`${path}.one`, value.one as string],
        [`${path}.other`, value.other as string],
      ];
    }
    return leaves(value as MessageTree, path);
  });
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("dictionaries", () => {
  const english = new Map(leaves(en));
  for (const [name, dict] of [
    ["hi", hi],
    ["mr", mr],
  ] as const) {
    it(`${name} has every key, nothing empty, and the same placeholders as English`, () => {
      const translated = new Map(leaves(dict));
      expect([...translated.keys()].sort()).toEqual([...english.keys()].sort());
      for (const [key, text] of translated) {
        expect(text.trim(), key).not.toBe("");
        // Plurals may drop {count} in "one" forms; otherwise the same values must be filled in.
        if (!key.endsWith(".one")) {
          expect(placeholders(text), key).toEqual(placeholders(english.get(key)!));
        }
      }
    });
  }
});

describe("translate", () => {
  const rules = new Intl.PluralRules("en-IN");
  it("fills values and picks plural forms", () => {
    expect(format("Hello {name}", { name: "Asha" }, rules)).toBe("Hello Asha");
    const sales = lookup(en, "dashboard.salesCount")!;
    expect(format(sales, { count: 1 }, rules)).toBe("1 sale");
    expect(format(sales, { count: 4 }, rules)).toBe("4 sales");
    expect(lookup(en, "dashboard.missing")).toBeUndefined();
  });

  it("translates schema message keys and leaves server messages alone", () => {
    const t = (key: string, vars?: Record<string, string | number>) =>
      format(lookup(hi, key) ?? key, vars, new Intl.PluralRules("hi-IN"));
    expect(translateMessage(t as never, msg("errors.passwordShort", { min: 8 }))).toBe(
      "कम से कम 8 अक्षर रखें",
    );
    expect(translateMessage(t as never, "This email is already registered")).toBe(
      "This email is already registered",
    );
  });
});

describe("switching language", () => {
  it("re-renders the login form in Hindi and translates its validation", async () => {
    render(<LoginForm />);
    expect(screen.getByText("Welcome back to PaviqBiz.")).toBeInTheDocument();
    act(() => setLocale("hi"));
    expect(document.cookie).toContain("pb_locale=hi");
    expect(document.documentElement.lang).toBe("hi-IN");
    expect(await screen.findByText("PaviqBiz में फिर से स्वागत है।")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "लॉग इन" }));
    expect(await screen.findByText("अपना पासवर्ड लिखें")).toBeInTheDocument();
  });

  it("formats dates in the chosen language with Latin digits; money stays ₹1,25,000", () => {
    setLocale("mr");
    const marathi = formatDate("2026-10-09");
    expect(marathi).toMatch(/09/);
    expect(marathi).not.toMatch(/[०-९]/); // no Devanagari digits
    expect(marathi).not.toBe("09 Oct 2026");
    expect(formatINR(125000)).toBe("₹1,25,000");
    setLocale("en");
    expect(formatDate("2026-10-09")).toBe("09 Oct 2026");
  });
});
