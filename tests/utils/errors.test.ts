import { describe, expect, it } from "vitest";
import { parseSiigoErrorResponse, SiigoApiError, toToolErrorResult } from "../../src/utils/errors";

describe("parseSiigoErrorResponse", () => {
  it("extracts Code/Message pairs from Siigo's error shape", () => {
    const body = JSON.stringify({
      Errors: [{ Code: "invalid_request", Message: "El campo 'name' es requerido" }],
    });

    const error = parseSiigoErrorResponse(400, body);

    expect(error).toBeInstanceOf(SiigoApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe("invalid_request");
    expect(error.message).toBe("invalid_request: El campo 'name' es requerido");
  });

  it("joins multiple errors with a separator", () => {
    const body = JSON.stringify({
      Errors: [
        { Code: "a", Message: "primero" },
        { Code: "b", Message: "segundo" },
      ],
    });

    const error = parseSiigoErrorResponse(422, body);

    expect(error.message).toBe("a: primero | b: segundo");
  });

  it("falls back to raw body text when it isn't JSON", () => {
    const error = parseSiigoErrorResponse(500, "Internal Server Error");

    expect(error.message).toBe("Internal Server Error");
    expect(error.status).toBe(500);
  });

  it("falls back to a generic HTTP message when the body is empty", () => {
    const error = parseSiigoErrorResponse(503, "");

    expect(error.message).toBe("HTTP 503");
  });

  it("never leaks the word access_key or token even if present upstream", () => {
    const body = JSON.stringify({
      Errors: [{ Code: "unauthorized", Message: "Credenciales inválidas" }],
    });

    const error = parseSiigoErrorResponse(401, body);

    expect(error.message.toLowerCase()).not.toContain("access_key");
    expect(error.message.toLowerCase()).not.toContain("token");
  });
});

describe("toToolErrorResult", () => {
  it("formats SiigoApiError as 'Siigo rechazó la solicitud'", () => {
    const result = toToolErrorResult(new SiigoApiError(400, "detalle del error"));

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Siigo rechazó la solicitud. Código: 400. Detalle: detalle del error");
  });

  it("formats unknown errors with a generic, secret-free message", () => {
    const result = toToolErrorResult(new Error("some low-level network failure with secret=abc123"));

    expect(result.content[0].text).toBe(
      "No fue posible comunicarse con la API de Siigo. Verifica la conexión e intenta nuevamente.",
    );
  });
});
