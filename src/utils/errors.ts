/**
 * Error handling shared by the Siigo HTTP client and by every MCP tool.
 * Never include headers, tokens, usernames or access keys in any message here.
 */

export class SiigoApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "SiigoApiError";
    this.status = status;
    this.code = code;
  }
}

interface SiigoErrorEntry {
  Code?: string;
  Message?: string;
}

interface SiigoErrorBody {
  Errors?: SiigoErrorEntry[];
}

/**
 * Siigo returns errors as `{ "Errors": [{ "Code": "...", "Message": "..." }] }`.
 * Falls back to raw body text when the response doesn't match that shape.
 */
export function parseSiigoErrorResponse(status: number, bodyText: string): SiigoApiError {
  if (!bodyText) {
    return new SiigoApiError(status, `HTTP ${status}`);
  }

  let parsed: SiigoErrorBody;

  try {
    parsed = JSON.parse(bodyText) as SiigoErrorBody;
  } catch {
    return new SiigoApiError(status, bodyText);
  }

  if (Array.isArray(parsed.Errors) && parsed.Errors.length > 0) {
    const detail = parsed.Errors.map(
      (entry) => `${entry.Code ?? "error"}: ${entry.Message ?? "Sin mensaje"}`,
    ).join(" | ");
    return new SiigoApiError(status, detail, parsed.Errors[0]?.Code);
  }

  return new SiigoApiError(status, JSON.stringify(parsed));
}

export interface ToolErrorResult {
  [key: string]: unknown;
  isError: true;
  content: [{ type: "text"; text: string }];
}

/**
 * Converts any error thrown by the Siigo client into a message an LLM can act on.
 */
export function toToolErrorResult(error: unknown): ToolErrorResult {
  if (error instanceof SiigoApiError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Siigo rechazó la solicitud. Código: ${error.status}. Detalle: ${error.message}`,
        },
      ],
    };
  }

  return {
    isError: true,
    content: [
      {
        type: "text",
        text: "No fue posible comunicarse con la API de Siigo. Verifica la conexión e intenta nuevamente.",
      },
    ],
  };
}
