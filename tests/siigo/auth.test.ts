import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSiigoTokenCacheForTests, getSiigoAccessToken } from "../../src/siigo/auth";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  clearSiigoTokenCacheForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("getSiigoAccessToken", () => {
  it("authenticates against POST /auth with username, access_key and Partner-Id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(201, { access_token: "token-123", expires_in: 86400, token_type: "Bearer" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv({
      SIIGO_USERNAME: "user@example.com",
      SIIGO_ACCESS_KEY: "secret-key",
      SIIGO_PARTNER_ID: "mcpclaude",
    });

    const token = await getSiigoAccessToken(env);

    expect(token).toBe("token-123");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.siigo.com/auth");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Partner-Id"]).toBe("mcpclaude");
    expect(JSON.parse(init.body as string)).toEqual({
      username: "user@example.com",
      access_key: "secret-key",
    });
  });

  it("reuses the cached token instead of re-authenticating", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(201, { access_token: "token-abc", expires_in: 86400 }));
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    const first = await getSiigoAccessToken(env);
    const second = await getSiigoAccessToken(env);

    expect(first).toBe("token-abc");
    expect(second).toBe("token-abc");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("re-authenticates once the cached token is close to expiring", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { access_token: "token-first", expires_in: 120 }))
      .mockResolvedValueOnce(jsonResponse(201, { access_token: "token-second", expires_in: 120 }));
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    const first = await getSiigoAccessToken(env);
    expect(first).toBe("token-first");

    // 120s expiry minus the 60s safety margin means it's stale after 61s.
    vi.advanceTimersByTime(61_000);

    const second = await getSiigoAccessToken(env);

    expect(second).toBe("token-second");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws a SiigoApiError when Siigo rejects the credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ Errors: [{ Code: "unauthorized", Message: "Credenciales inválidas" }] }), {
        status: 401,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    await expect(getSiigoAccessToken(env)).rejects.toMatchObject({
      status: 401,
      message: "unauthorized: Credenciales inválidas",
    });
  });

  it("throws a SiigoApiError when the response has no access_token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, {}));
    vi.stubGlobal("fetch", fetchMock);

    const env = createTestEnv();

    await expect(getSiigoAccessToken(env)).rejects.toBeInstanceOf(SiigoApiError);
  });
});
