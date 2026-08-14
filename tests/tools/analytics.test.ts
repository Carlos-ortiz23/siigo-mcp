import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerAnalyticsTools } from "../../src/tools/analytics";
import { createTestEnv } from "../test-env";

const listInvoicesMock = vi.fn();
const listPurchasesMock = vi.fn();
const listProductsMock = vi.fn();

vi.mock("../../src/siigo/invoices", () => ({
  listInvoices: (...args: unknown[]) => listInvoicesMock(...args),
}));

vi.mock("../../src/siigo/purchases", () => ({
  listPurchases: (...args: unknown[]) => listPurchasesMock(...args),
}));

vi.mock("../../src/siigo/products", () => ({
  listProducts: (...args: unknown[]) => listProductsMock(...args),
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
  registerAnalyticsTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listInvoicesMock.mockReset();
  listPurchasesMock.mockReset();
  listProductsMock.mockReset();
});

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv",
    document: { id: 1 },
    name: "FV-1-1",
    date: "2026-01-01",
    customer: { identification: "900111222" },
    total: 100000,
    balance: 0,
    annulled: false,
    ...overrides,
  };
}

describe("siigo_resumen_ventas", () => {
  it("excludes annulled invoices from totals and ranks top customers", async () => {
    listInvoicesMock.mockResolvedValue({
      pagination: { page: 1, page_size: 100, total_results: 3 },
      results: [
        invoice({ customer: { identification: "A" }, total: 100 }),
        invoice({ customer: { identification: "A" }, total: 50 }),
        invoice({ customer: { identification: "B" }, total: 30, annulled: true }),
      ],
    });

    const result = await setup().tools.get("siigo_resumen_ventas")!({
      fecha_inicio: "2026-01-01",
      fecha_fin: "2026-01-31",
    });

    expect(result.structuredContent.actual.totalVentas).toBe(150);
    expect(result.structuredContent.actual.numeroFacturas).toBe(2);
    expect(result.structuredContent.actual.facturasAnuladas).toBe(1);
    expect(result.structuredContent.actual.clientesPrincipales[0]).toEqual({ identification: "A", total: 150 });
    expect(result.content[0].text).toContain("Facturas anuladas excluidas del total: 1");
  });

  it("computes a period comparison when comparison dates are given", async () => {
    listInvoicesMock
      .mockResolvedValueOnce({ results: [invoice({ total: 200 })] })
      .mockResolvedValueOnce({ results: [invoice({ total: 100 })] });

    const result = await setup().tools.get("siigo_resumen_ventas")!({
      fecha_inicio: "2026-02-01",
      fecha_fin: "2026-02-28",
      fecha_inicio_comparacion: "2026-01-01",
      fecha_fin_comparacion: "2026-01-31",
    });

    expect(result.structuredContent.comparacion.totalVentas).toBe(100);
    expect(result.structuredContent.comparacion.variacionPorcentual).toBe(100);
    expect(result.content[0].text).toContain("Variación: 100.0%");
  });
});

describe("siigo_resumen_compras", () => {
  it("aggregates totals and ranks top suppliers", async () => {
    listPurchasesMock.mockResolvedValue({
      results: [
        { id: "p1", document: { id: 1 }, date: "2026-01-01", supplier: { identification: "S1" }, total: 500 },
        { id: "p2", document: { id: 1 }, date: "2026-01-02", supplier: { identification: "S1" }, total: 300 },
      ],
    });

    const result = await setup().tools.get("siigo_resumen_compras")!({
      fecha_inicio: "2026-01-01",
      fecha_fin: "2026-01-31",
    });

    expect(result.structuredContent.totalCompras).toBe(800);
    expect(result.structuredContent.numeroCompras).toBe(2);
    expect(result.structuredContent.proveedoresPrincipales[0]).toEqual({ identification: "S1", total: 800 });
  });
});

describe("siigo_resumen_cartera", () => {
  it("only sums positive balances from non-annulled invoices", async () => {
    listInvoicesMock.mockResolvedValue({
      results: [
        invoice({ customer: { identification: "A" }, balance: 100 }),
        invoice({ customer: { identification: "A" }, balance: 0 }),
        invoice({ customer: { identification: "B" }, balance: 50, annulled: true }),
      ],
    });

    const result = await setup().tools.get("siigo_resumen_cartera")!({});

    expect(result.structuredContent.totalCartera).toBe(100);
    expect(result.structuredContent.facturasConSaldo).toBe(1);
    expect(result.structuredContent.deudoresPrincipales).toEqual([{ identification: "A", total: 100 }]);
  });
});

describe("siigo_consultar_inventario", () => {
  it("looks up a single product by codigo directly", async () => {
    listProductsMock.mockResolvedValue({
      results: [{ id: "p1", code: "SKU-1", name: "Camiseta", available_quantity: 2, stock_control: true }],
    });

    const result = await setup().tools.get("siigo_consultar_inventario")!({ codigo: "SKU-1" });

    expect(listProductsMock).toHaveBeenCalledWith(expect.anything(), { code: "SKU-1", stock_control: true });
    expect(result.content[0].text).toContain("stock bajo");
    expect(result.structuredContent.product.code).toBe("SKU-1");
  });

  it("scans the catalog and flags low-stock products when no codigo is given", async () => {
    listProductsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 100, total_results: 2 },
      results: [
        { id: "p1", code: "A", name: "Producto A", available_quantity: 1, stock_control: true },
        { id: "p2", code: "B", name: "Producto B", available_quantity: 50, stock_control: true },
      ],
    });

    const result = await setup().tools.get("siigo_consultar_inventario")!({ umbral_stock_bajo: 5 });

    expect(result.structuredContent.totalUnidades).toBe(51);
    expect(result.structuredContent.productosStockBajo).toBe(1);
    expect(result.content[0].text).toContain("Producto A");
  });
});

describe("siigo_resumen_financiero", () => {
  it("combines sales, purchases and cartera into an estimated gross profit", async () => {
    listInvoicesMock.mockResolvedValue({ results: [invoice({ total: 1000, balance: 200 })] });
    listPurchasesMock.mockResolvedValue({
      results: [{ id: "p1", document: { id: 1 }, date: "2026-01-01", supplier: { identification: "S1" }, total: 400 }],
    });

    const result = await setup().tools.get("siigo_resumen_financiero")!({
      fecha_inicio: "2026-01-01",
      fecha_fin: "2026-01-31",
    });

    expect(result.structuredContent.utilidadEstimada).toBe(600);
    expect(result.content[0].text).toContain("no es un estado financiero formal");
  });
});
