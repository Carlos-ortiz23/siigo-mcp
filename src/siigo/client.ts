import { getSiigoAccessToken } from "./auth";
import { parseSiigoErrorResponse, SiigoApiError } from "../utils/errors";

const SIIGO_API_BASE = "https://api.siigo.com";

export type SiigoQueryValue = string | number | boolean | undefined;
export type SiigoQuery = Record<string, SiigoQueryValue>;
export type SiigoHttpMethod = "GET" | "POST" | "PUT" | "PATCH";

export interface SiigoRequestOptions {
  method?: SiigoHttpMethod;
  path: string;
  query?: SiigoQuery;
  body?: unknown;
}

function buildQueryString(query?: SiigoQuery): string {
  if (!query) return "";

  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }

  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

/**
 * Centralized HTTP client for the Siigo API: handles auth, headers, query
 * building, JSON (de)serialization and error normalization in one place so
 * individual resource modules never touch `fetch` directly.
 */
export async function siigoRequest<T>(env: Env, options: SiigoRequestOptions): Promise<T> {
  const method = options.method ?? "GET";
  const token = await getSiigoAccessToken(env);
  const url = `${SIIGO_API_BASE}${options.path}${buildQueryString(options.query)}`;

  let response: Response;

  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Partner-Id": env.SIIGO_PARTNER_ID,
        "Content-Type": "application/json",
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new SiigoApiError(0, "No fue posible comunicarse con la API de Siigo.");
  }

  const bodyText = await response.text();

  if (!response.ok) {
    throw parseSiigoErrorResponse(response.status, bodyText);
  }

  if (!bodyText) {
    return undefined as T;
  }

  try {
    return JSON.parse(bodyText) as T;
  } catch {
    throw new SiigoApiError(response.status, "Siigo respondió con un formato inesperado.");
  }
}

export function siigoGet<T>(env: Env, path: string, query?: SiigoQuery): Promise<T> {
  return siigoRequest<T>(env, { method: "GET", path, query });
}

export function siigoPost<T>(env: Env, path: string, body: unknown): Promise<T> {
  return siigoRequest<T>(env, { method: "POST", path, body });
}

export function siigoPut<T>(env: Env, path: string, body: unknown): Promise<T> {
  return siigoRequest<T>(env, { method: "PUT", path, body });
}

export function siigoPatch<T>(env: Env, path: string, body: unknown): Promise<T> {
  return siigoRequest<T>(env, { method: "PATCH", path, body });
}
