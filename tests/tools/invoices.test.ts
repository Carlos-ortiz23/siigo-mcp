import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerInvoiceTools } from "../../src/tools/invoices";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listInvoicesMock = vi.fn();
const getInvoiceMock = vi.fn();
const createInvoiceMock = vi.fn();

vi.mock("../../src/siigo/invoices", () => ({
  listInvoices: (...args: unknown[]) => listInvoicesMock(...args),
  getInvoice: (...args: unknown[]) => getInvoiceMock(...args),
  createInvoice: (...args: unknown[]) => createInvoiceMock(...args),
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
  registerInvoiceTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listInvoicesMock.mockReset();
  getInvoiceMock.mockReset();
  createInvoiceMock.mockReset();
});

describe("siigo_listar_facturas", () => {
  it("formats invoice lines with total, balance and estado", async () => {
    listInvoicesMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        {
          id: "inv-1",
          document: { id: 22 },
          name: "FV-1-100",
          date: "2026-01-15",
          customer: { identification: "900123456" },
          total: 119000,
          balance: 0,
          annulled: false,
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_facturas")!({});

    expect(result.content[0].text).toContain("FV-1-100");
    expect(result.content[0].text).toContain("900123456");
    expect(result.content[0].text).toContain("vigente");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("marks annulled invoices as such", async () => {
    listInvoicesMock.mockResolvedValue({
      results: [
        {
          id: "inv-2",
          document: { id: 22 },
          name: "FV-1-101",
          date: "2026-01-16",
          customer: { identification: "900123456" },
          total: 50000,
          balance: 50000,
          annulled: true,
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_facturas")!({});

    expect(result.content[0].text).toContain("anulada");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listInvoicesMock.mockRejectedValue(new SiigoApiError(400, "bad_request: filtro inválido"));

    const result = await setup().tools.get("siigo_listar_facturas")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: bad_request: filtro inválido",
    );
  });
});

describe("siigo_obtener_factura", () => {
  it("returns the invoice detail by id", async () => {
    getInvoiceMock.mockResolvedValue({
      id: "inv-1",
      document: { id: 22 },
      name: "FV-1-100",
      date: "2026-01-15",
      customer: { identification: "900123456" },
      total: 119000,
    });

    const result = await setup().tools.get("siigo_obtener_factura")!({ id: "inv-1" });

    expect(getInvoiceMock).toHaveBeenCalledWith(expect.anything(), "inv-1");
    expect(result.structuredContent.invoice.id).toBe("inv-1");
  });
});

describe("siigo_crear_factura", () => {
  const baseInput = {
    document_id: 22,
    date: "2026-02-01",
    customer_identification: "900123456",
    seller: 629,
    items: [{ code: "SKU-1", quantity: 1, price: 50000 }],
    payments: [{ id: 5636, value: 50000 }],
  };

  it("defaults stamp.send and mail.send to false when not explicitly requested", async () => {
    createInvoiceMock.mockResolvedValue({
      id: "inv-new",
      document: { id: 22 },
      name: "FV-1-102",
      date: "2026-02-01",
      customer: { identification: "900123456" },
      total: 50000,
    });

    const result = await setup().tools.get("siigo_crear_factura")!(baseInput);

    expect(createInvoiceMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ stamp: { send: false }, mail: { send: false } }),
    );
    expect(result.content[0].text).toContain("✅ Factura creada en Siigo");
    expect(result.structuredContent.invoice.id).toBe("inv-new");
  });

  it("only sends to DIAN/email when explicitly requested true", async () => {
    createInvoiceMock.mockResolvedValue({
      id: "inv-new-2",
      document: { id: 22 },
      name: "FV-1-103",
      date: "2026-02-01",
      customer: { identification: "900123456" },
      total: 50000,
    });

    await setup().tools.get("siigo_crear_factura")!({
      ...baseInput,
      enviar_a_dian: true,
      enviar_por_email: true,
    });

    expect(createInvoiceMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ stamp: { send: true }, mail: { send: true } }),
    );
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createInvoiceMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: vendedor inexistente"));

    const result = await setup().tools.get("siigo_crear_factura")!(baseInput);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: vendedor inexistente",
    );
  });
});
