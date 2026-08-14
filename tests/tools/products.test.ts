import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerProductTools } from "../../src/tools/products";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listProductsMock = vi.fn();
const getProductMock = vi.fn();
const createProductMock = vi.fn();

vi.mock("../../src/siigo/products", () => ({
  listProducts: (...args: unknown[]) => listProductsMock(...args),
  getProduct: (...args: unknown[]) => getProductMock(...args),
  createProduct: (...args: unknown[]) => createProductMock(...args),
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
  registerProductTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listProductsMock.mockReset();
  getProductMock.mockReset();
  createProductMock.mockReset();
});

describe("siigo_listar_productos", () => {
  it("formats a list result including inventory status", async () => {
    listProductsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        { id: "p1", code: "SKU-1", name: "Camiseta", active: true, stock_control: true, available_quantity: 12 },
      ],
    });

    const result = await setup().tools.get("siigo_listar_productos")!({});

    expect(result.content[0].text).toContain("Camiseta");
    expect(result.content[0].text).toContain("SKU-1");
    expect(result.content[0].text).toContain("12 disponibles");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listProductsMock.mockRejectedValue(new SiigoApiError(404, "not_found: producto no existe"));

    const result = await setup().tools.get("siigo_listar_productos")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 404. Detalle: not_found: producto no existe",
    );
  });

  it("joins up to 20 ids into a comma-separated filter via listProducts", async () => {
    listProductsMock.mockResolvedValue({ results: [] });

    await setup().tools.get("siigo_listar_productos")!({ ids: ["a", "b"] });

    expect(listProductsMock).toHaveBeenCalledWith(expect.anything(), { ids: ["a", "b"] });
  });
});

describe("siigo_buscar_producto", () => {
  it("rejects when neither codigo nor nombre is provided", async () => {
    const result = await setup().tools.get("siigo_buscar_producto")!({});

    expect(result.isError).toBe(true);
    expect(listProductsMock).not.toHaveBeenCalled();
  });

  it("searches by exact code in a single call", async () => {
    listProductsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [{ id: "p1", code: "SKU-1", name: "Camiseta", active: true }],
    });

    const result = await setup().tools.get("siigo_buscar_producto")!({ codigo: "SKU-1" });

    expect(listProductsMock).toHaveBeenCalledTimes(1);
    expect(listProductsMock.mock.calls[0]?.[1]).toMatchObject({ code: "SKU-1" });
    expect(result.content[0].text).toContain("Camiseta");
  });

  it("paginates and filters by name/reference/description client-side", async () => {
    listProductsMock
      .mockResolvedValueOnce({
        pagination: { page: 1, page_size: 2, total_results: 4 },
        results: [
          { id: "1", code: "A", name: "Camiseta azul", active: true },
          { id: "2", code: "B", name: "Pantalón", active: true },
        ],
      })
      .mockResolvedValueOnce({
        pagination: { page: 2, page_size: 2, total_results: 4 },
        results: [
          { id: "3", code: "C", name: "Camiseta roja", active: true },
          { id: "4", code: "D", name: "Zapatos", active: true },
        ],
      });

    const result = await setup().tools.get("siigo_buscar_producto")!({ nombre: "camiseta" });

    expect(listProductsMock).toHaveBeenCalledTimes(2);
    expect(result.structuredContent.results.map((p: { id: string }) => p.id)).toEqual(["1", "3"]);
  });
});

describe("siigo_obtener_producto", () => {
  it("returns the product detail by id", async () => {
    getProductMock.mockResolvedValue({ id: "p1", code: "SKU-1", name: "Camiseta", active: true });

    const result = await setup().tools.get("siigo_obtener_producto")!({ id: "p1" });

    expect(getProductMock).toHaveBeenCalledWith(expect.anything(), "p1");
    expect(result.structuredContent.product.id).toBe("p1");
  });
});

describe("siigo_crear_producto", () => {
  it("creates the product and reports success", async () => {
    createProductMock.mockResolvedValue({ id: "new-id", code: "SKU-1", name: "Camiseta", active: true });

    const payload = { code: "SKU-1", name: "Camiseta", account_group: 1 };
    const result = await setup().tools.get("siigo_crear_producto")!(payload);

    expect(createProductMock).toHaveBeenCalledWith(expect.anything(), payload);
    expect(result.content[0].text).toContain("✅ Producto creado en Siigo");
    expect(result.structuredContent.product.id).toBe("new-id");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createProductMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: código duplicado"));

    const result = await setup().tools.get("siigo_crear_producto")!({
      code: "SKU-1",
      name: "Camiseta",
      account_group: 1,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: código duplicado",
    );
  });
});
