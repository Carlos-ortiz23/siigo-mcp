import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSiigoTokenCacheForTests } from "../../src/siigo/auth";
import { siigoGet, siigoPost, siigoRequest } from "../../src/siigo/client";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const AUTH_RESPONSE = jsonResponse(201, { access_token: "test-token", expires_in: 86400 });

beforeEach(() => {
  clearSiigoTokenCacheForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("siigoRequest", () => {
  it("authenticates first, then calls the target endpoint with Bearer + Partner-Id headers", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.resolve(jsonResponse(200, { results: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv({ SIIGO_PARTNER_ID: "mcpclaude" });

    await siigoGet(env, "/v1/customers");

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.siigo.com/v1/customers");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-token");
    expect(headers["Partner-Id"]).toBe("mcpclaude");
  });

  it("serializes query params, skipping undefined values", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.resolve(jsonResponse(200, { results: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    await siigoGet(env, "/v1/products", { code: "ABC", page: 2, warehouse_id: undefined });

    const [url] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.siigo.com/v1/products?code=ABC&page=2");
  });

  it("sends a JSON-encoded body for POST requests", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.resolve(jsonResponse(201, { id: "new-id" }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    const result = await siigoPost<{ id: string }>(env, "/v1/customers", { name: ["Acme"] });

    expect(result).toEqual({ id: "new-id" });
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ name: ["Acme"] });
  });

  it("throws a SiigoApiError with Siigo's Code/Message detail on non-ok responses", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.resolve(
        new Response(JSON.stringify({ Errors: [{ Code: "not_found", Message: "Cliente no existe" }] }), {
          status: 404,
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    await expect(siigoGet(env, "/v1/customers/does-not-exist")).rejects.toMatchObject({
      status: 404,
      message: "not_found: Cliente no existe",
    });
  });

  it("returns undefined for empty response bodies", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.resolve(new Response("", { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    const result = await siigoRequest(env, { path: "/v1/customers/1", method: "GET" });

    expect(result).toBeUndefined();
  });

  it("wraps low-level network failures into a SiigoApiError without leaking internals", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "https://api.siigo.com/auth") return Promise.resolve(AUTH_RESPONSE.clone());
      return Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1:443"));
    });
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    await expect(siigoGet(env, "/v1/customers")).rejects.toBeInstanceOf(SiigoApiError);
    await expect(siigoGet(env, "/v1/customers")).rejects.toMatchObject({
      message: "No fue posible comunicarse con la API de Siigo.",
    });
  });
});
