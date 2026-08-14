import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerReceiptTools } from "../../src/tools/receipts";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listReceiptsMock = vi.fn();
const getReceiptMock = vi.fn();
const createReceiptMock = vi.fn();

vi.mock("../../src/siigo/receipts", () => ({
  listReceipts: (...args: unknown[]) => listReceiptsMock(...args),
  getReceipt: (...args: unknown[]) => getReceiptMock(...args),
  createReceipt: (...args: unknown[]) => createReceiptMock(...args),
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
  registerReceiptTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listReceiptsMock.mockReset();
  getReceiptMock.mockReset();
  createReceiptMock.mockReset();
});

describe("siigo_listar_recibos_caja", () => {
  it("formats receipt lines with type and value", async () => {
    listReceiptsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        {
          id: "rc-1",
          document: { id: 50 },
          name: "RC-1-10",
          date: "2026-02-05",
          type: "DebtPayment",
          customer: { identification: "900123456" },
          total: 100000,
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_recibos_caja")!({});

    expect(result.content[0].text).toContain("RC-1-10");
    expect(result.content[0].text).toContain("DebtPayment");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("falls back to payment.value when total isn't present", async () => {
    listReceiptsMock.mockResolvedValue({
      results: [
        {
          id: "rc-2",
          document: { id: 50 },
          date: "2026-02-06",
          customer: { identification: "900123456" },
          payment: { id: 5, value: 42000 },
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_recibos_caja")!({});

    expect(result.content[0].text).toContain("42000");
  });

  it("surfaces a 404 from Siigo as-is when the listing endpoint isn't available", async () => {
    listReceiptsMock.mockRejectedValue(new SiigoApiError(404, "Resource not found"));

    const result = await setup().tools.get("siigo_listar_recibos_caja")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Siigo rechazó la solicitud. Código: 404. Detalle: Resource not found");
  });
});

describe("siigo_obtener_recibo_caja", () => {
  it("returns the receipt detail by id", async () => {
    getReceiptMock.mockResolvedValue({
      id: "rc-1",
      document: { id: 50 },
      date: "2026-02-05",
      customer: { identification: "900123456" },
      total: 100000,
    });

    const result = await setup().tools.get("siigo_obtener_recibo_caja")!({ id: "rc-1" });

    expect(getReceiptMock).toHaveBeenCalledWith(expect.anything(), "rc-1");
    expect(result.structuredContent.receipt.id).toBe("rc-1");
  });
});

describe("siigo_crear_recibo_caja", () => {
  it("rejects a DebtPayment receipt with no items, without calling Siigo", async () => {
    const result = await setup().tools.get("siigo_crear_recibo_caja")!({
      document_id: 50,
      date: "2026-02-05",
      type: "DebtPayment",
      customer_identification: "900123456",
      payment_id: 5,
      payment_value: 42000,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("DebtPayment");
    expect(createReceiptMock).not.toHaveBeenCalled();
  });

  it("allows an AdvancePayment receipt with no items", async () => {
    createReceiptMock.mockResolvedValue({
      id: "rc-new",
      document: { id: 50 },
      date: "2026-02-05",
      type: "AdvancePayment",
      customer: { identification: "900123456" },
      payment: { id: 5, value: 42000 },
    });

    const result = await setup().tools.get("siigo_crear_recibo_caja")!({
      document_id: 50,
      date: "2026-02-05",
      type: "AdvancePayment",
      customer_identification: "900123456",
      payment_id: 5,
      payment_value: 42000,
    });

    expect(createReceiptMock).toHaveBeenCalledTimes(1);
    expect(result.content[0].text).toContain("✅ Recibo de caja creado en Siigo");
    expect(result.structuredContent.receipt.id).toBe("rc-new");
  });

  it("creates a DebtPayment receipt when items are provided", async () => {
    createReceiptMock.mockResolvedValue({
      id: "rc-new-2",
      document: { id: 50 },
      date: "2026-02-05",
      type: "DebtPayment",
      customer: { identification: "900123456" },
      payment: { id: 5, value: 42000 },
    });

    const result = await setup().tools.get("siigo_crear_recibo_caja")!({
      document_id: 50,
      date: "2026-02-05",
      type: "DebtPayment",
      customer_identification: "900123456",
      payment_id: 5,
      payment_value: 42000,
      items: [{ due: { prefix: "FV", consecutive: 100 }, value: 42000 }],
    });

    expect(createReceiptMock).toHaveBeenCalledTimes(1);
    expect(result.structuredContent.receipt.id).toBe("rc-new-2");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createReceiptMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: pago inválido"));

    const result = await setup().tools.get("siigo_crear_recibo_caja")!({
      document_id: 50,
      date: "2026-02-05",
      type: "AdvancePayment",
      customer_identification: "900123456",
      payment_id: 5,
      payment_value: 42000,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: pago inválido",
    );
  });
});
