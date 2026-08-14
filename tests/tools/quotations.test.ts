import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerQuotationTools } from "../../src/tools/quotations";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listQuotationsMock = vi.fn();
const getQuotationMock = vi.fn();
const createQuotationMock = vi.fn();

vi.mock("../../src/siigo/quotations", () => ({
  listQuotations: (...args: unknown[]) => listQuotationsMock(...args),
  getQuotation: (...args: unknown[]) => getQuotationMock(...args),
  createQuotation: (...args: unknown[]) => createQuotationMock(...args),
}));

type ToolHandler = (input: Record<string, unknown>) => Promise<any>;

class FakeMcpServer {
  tools = new Map<string, ToolHandler>();
  registerTool(name: string, _config: unknown, handler: ToolHandler): void {
    this.tools.set(name, handler);
  }
}

function setup(): FakeMcpServer {
  const server = new FakeMcpServer();
  registerQuotationTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listQuotationsMock.mockReset();
  getQuotationMock.mockReset();
  createQuotationMock.mockReset();
});

describe("siigo_listar_cotizaciones", () => {
  it("formats quotation lines with customer and total", async () => {
    listQuotationsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        {
          id: "quo-1",
          document: { id: 40 },
          name: "COT-1-25",
          date: "2026-02-01",
          customer: { identification: "900123456" },
          total: 75000,
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_cotizaciones")!({});

    expect(result.content[0].text).toContain("COT-1-25");
    expect(result.content[0].text).toContain("900123456");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listQuotationsMock.mockRejectedValue(new SiigoApiError(400, "bad_request: filtro inválido"));

    const result = await setup().tools.get("siigo_listar_cotizaciones")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: bad_request: filtro inválido",
    );
  });
});

describe("siigo_obtener_cotizacion", () => {
  it("returns the quotation detail by id", async () => {
    getQuotationMock.mockResolvedValue({
      id: "quo-1",
      document: { id: 40 },
      name: "COT-1-25",
      date: "2026-02-01",
      customer: { identification: "900123456" },
      total: 75000,
    });

    const result = await setup().tools.get("siigo_obtener_cotizacion")!({ id: "quo-1" });

    expect(getQuotationMock).toHaveBeenCalledWith(expect.anything(), "quo-1");
    expect(result.structuredContent.quotation.id).toBe("quo-1");
  });
});

describe("siigo_crear_cotizacion", () => {
  const input = {
    document_id: 40,
    date: "2026-02-01",
    customer_identification: "900123456",
    items: [{ code: "SKU-1", quantity: 2, price: 50000 }],
  };

  it("maps flat input into the nested Siigo payload and reports success", async () => {
    createQuotationMock.mockResolvedValue({
      id: "quo-new",
      document: { id: 40 },
      name: "COT-1-26",
      date: "2026-02-01",
      customer: { identification: "900123456" },
      total: 100000,
    });

    const result = await setup().tools.get("siigo_crear_cotizacion")!(input);

    expect(createQuotationMock).toHaveBeenCalledWith(expect.anything(), {
      document: { id: 40 },
      date: "2026-02-01",
      customer: { identification: "900123456", branch_office: undefined },
      cost_center: undefined,
      currency: undefined,
      seller: undefined,
      items: input.items,
    });
    expect(result.content[0].text).toContain("✅ Cotización creada en Siigo");
    expect(result.structuredContent.quotation.id).toBe("quo-new");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createQuotationMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: cliente inexistente"));

    const result = await setup().tools.get("siigo_crear_cotizacion")!(input);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: cliente inexistente",
    );
  });
});
