import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerPurchaseTools } from "../../src/tools/purchases";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listPurchasesMock = vi.fn();
const getPurchaseMock = vi.fn();

vi.mock("../../src/siigo/purchases", () => ({
  listPurchases: (...args: unknown[]) => listPurchasesMock(...args),
  getPurchase: (...args: unknown[]) => getPurchaseMock(...args),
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
  registerPurchaseTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listPurchasesMock.mockReset();
  getPurchaseMock.mockReset();
});

describe("siigo_listar_compras", () => {
  it("formats purchase lines with supplier, total and balance", async () => {
    listPurchasesMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        {
          id: "pur-1",
          document: { id: 30 },
          name: "CC-1-50",
          date: "2026-01-10",
          supplier: { identification: "800111222" },
          total: 250000,
          balance: 250000,
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_compras")!({});

    expect(result.content[0].text).toContain("CC-1-50");
    expect(result.content[0].text).toContain("800111222");
    expect(result.content[0].text).toContain("250000");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listPurchasesMock.mockRejectedValue(new SiigoApiError(404, "not_found: no existe"));

    const result = await setup().tools.get("siigo_listar_compras")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Siigo rechazó la solicitud. Código: 404. Detalle: not_found: no existe");
  });
});

describe("siigo_obtener_compra", () => {
  it("returns the purchase detail by id", async () => {
    getPurchaseMock.mockResolvedValue({
      id: "pur-1",
      document: { id: 30 },
      date: "2026-01-10",
      supplier: { identification: "800111222" },
      total: 250000,
    });

    const result = await setup().tools.get("siigo_obtener_compra")!({ id: "pur-1" });

    expect(getPurchaseMock).toHaveBeenCalledWith(expect.anything(), "pur-1");
    expect(result.structuredContent.purchase.id).toBe("pur-1");
  });
});
