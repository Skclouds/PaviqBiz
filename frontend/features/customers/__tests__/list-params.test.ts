import { describe, expect, it } from "vitest";

import { parseListParams, toQueryString } from "@/features/customers/list-params";

describe("parseListParams", () => {
  it("uses defaults for an empty URL", () => {
    expect(parseListParams(new URLSearchParams())).toEqual({
      q: undefined,
      city: undefined,
      status: "active",
      sort: "-created_at",
      page: 1,
    });
  });

  it("ignores invalid values (URLs are user input)", () => {
    const params = parseListParams(
      new URLSearchParams("status=deleted&sort=password&page=-3&q=%20%20"),
    );
    expect(params).toMatchObject({ status: "active", sort: "-created_at", page: 1, q: undefined });
  });

  it("round-trips through the query string", () => {
    const qs = "q=ravi&city=Pune&status=archived&sort=name&page=3";
    expect(toQueryString(parseListParams(new URLSearchParams(qs)))).toBe(qs);
  });

  it("omits defaults from the query string", () => {
    expect(toQueryString({ status: "active", sort: "-created_at", page: 1 })).toBe("");
  });
});
