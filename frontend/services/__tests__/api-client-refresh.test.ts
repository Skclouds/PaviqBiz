import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REFRESH_PATH, api } from "@/services/api-client";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const unauthorized = () =>
  json(401, { error: { code: "NOT_AUTHENTICATED", message: "Authentication required" } });

const fetchMock = vi.fn<typeof fetch>();
const calledPaths = () => fetchMock.mock.calls.map(([input]) => String(input));

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("session refresh", () => {
  it("refreshes once on 401 and retries the original request", async () => {
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(json(200, { data: {} })) // refresh
      .mockResolvedValueOnce(json(200, { data: { ok: true } }));

    const result = await api.get<{ data: { ok: boolean } }>("/api/v1/thing");

    expect(result.data.ok).toBe(true);
    expect(calledPaths()).toEqual(["/api/v1/thing", REFRESH_PATH, "/api/v1/thing"]);
  });

  it("gives up with the original 401 when refresh fails", async () => {
    fetchMock.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized());

    const error = await api.get("/api/v1/thing").catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 401, code: "NOT_AUTHENTICATED" });
    expect(calledPaths()).toEqual(["/api/v1/thing", REFRESH_PATH]);
  });

  it("shares one refresh between concurrent 401s", async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input);
      if (path === REFRESH_PATH) return json(200, { data: {} });
      const retried = calledPaths().filter((p) => p === path).length > 1;
      return retried ? json(200, { data: path }) : unauthorized();
    });

    await Promise.all([api.get("/api/v1/a"), api.get("/api/v1/b")]);

    expect(calledPaths().filter((p) => p === REFRESH_PATH)).toHaveLength(1);
  });

  it("does not refresh when told not to (login/signup)", async () => {
    fetchMock.mockResolvedValueOnce(
      json(401, { error: { code: "INVALID_CREDENTIALS", message: "Incorrect email or password" } }),
    );

    const error = await api
      .post("/api/v1/auth/login", {}, { skipAuthRefresh: true })
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
