import { parseSiigoErrorResponse, SiigoApiError } from "../utils/errors";

const SIIGO_AUTH_URL = "https://api.siigo.com/auth";

/** Renew the token this long before it actually expires, to absorb request latency. */
const TOKEN_SAFETY_MARGIN_MS = 60_000;

interface SiigoAuthResponse {
  access_token?: string;
  expires_in?: number;
  token_type?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

/**
 * Module-level cache, reused across requests on the same warm Worker isolate.
 * Not persisted across cold starts — that's fine, auth is cheap and this is
 * a latency optimization, not a durability guarantee.
 */
let cachedToken: CachedToken | null = null;

export async function getSiigoAccessToken(env: Env): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - TOKEN_SAFETY_MARGIN_MS) {
    return cachedToken.token;
  }

  const response = await fetch(SIIGO_AUTH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Partner-Id": env.SIIGO_PARTNER_ID,
    },
    body: JSON.stringify({
      username: env.SIIGO_USERNAME,
      access_key: env.SIIGO_ACCESS_KEY,
    }),
  });

  const bodyText = await response.text();

  if (!response.ok) {
    throw parseSiigoErrorResponse(response.status, bodyText);
  }

  let data: SiigoAuthResponse;

  try {
    data = JSON.parse(bodyText) as SiigoAuthResponse;
  } catch {
    throw new SiigoApiError(
      response.status,
      "Siigo respondió con un formato inesperado durante la autenticación.",
    );
  }

  if (!data.access_token) {
    throw new SiigoApiError(response.status, "Siigo no devolvió un access_token.");
  }

  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };

  return cachedToken.token;
}

/** Test-only escape hatch — production code never needs to clear the cache. */
export function clearSiigoTokenCacheForTests(): void {
  cachedToken = null;
}
