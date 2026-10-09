import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, GENERIC_ERROR_MESSAGE, api, buildUrl } from "@/services/api-client";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("buildUrl", () => {
  it("drops empty query values", () => {
    expect(buildUrl("/api/v1/customers", { q: "ram", page: 2, status: "", x: undefined })).toBe(
      "/api/v1/customers?q=ram&page=2",
    );
  });
});

describe("api client", () => {
  it("returns the parsed body and sends cookies", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: { id: "1" } }));

    const result = await api.get<{ data: { id: string } }>("/api/v1/thing");

    expect(result.data.id).toBe("1");
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.credentials).toBe("include");
    expect(init?.method).toBe("GET");
  });

  it("JSON-encodes request bodies", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: {} }));

    await api.post("/api/v1/customers", { name: "Ravi" });

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.body).toBe(JSON.stringify({ name: "Ravi" }));
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("maps the API error envelope to ApiError", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(404, { error: { code: "CUSTOMER_NOT_FOUND", message: "Customer not found" } }),
    );

    const error = await api.get("/api/v1/customers/123").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      code: "CUSTOMER_NOT_FOUND",
      message: "Customer not found",
    });
  });

  it("uses a generic message for non-JSON failures", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad Gateway</html>", { status: 502 }));

    const error = await api.get("/api/v1/x").catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 502,
      code: "HTTP_ERROR",
      message: GENERIC_ERROR_MESSAGE,
    });
  });

  it("reports network failures", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await api.get("/api/v1/x").catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("times out slow requests", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );

    const pending = api.get("/api/v1/slow", { timeoutMs: 1000 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await pending).toMatchObject({ code: "TIMEOUT" });
  });
});
