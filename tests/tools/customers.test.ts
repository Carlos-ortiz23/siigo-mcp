import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerCustomerTools } from "../../src/tools/customers";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listCustomersMock = vi.fn();
const getCustomerMock = vi.fn();
const createCustomerMock = vi.fn();

vi.mock("../../src/siigo/customers", () => ({
  listCustomers: (...args: unknown[]) => listCustomersMock(...args),
  getCustomer: (...args: unknown[]) => getCustomerMock(...args),
  createCustomer: (...args: unknown[]) => createCustomerMock(...args),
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
  registerCustomerTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listCustomersMock.mockReset();
  getCustomerMock.mockReset();
  createCustomerMock.mockReset();
});

describe("siigo_listar_clientes", () => {
  it("formats a list result with pagination info", async () => {
    listCustomersMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [{ id: "abc", identification: "900123456", name: ["Acme", "SAS"], active: true }],
    });

    const result = await setup().tools.get("siigo_listar_clientes")!({});

    expect(result.content[0].text).toContain("Acme SAS");
    expect(result.content[0].text).toContain("900123456");
    expect(result.content[0].text).toContain("Página 1 de 1");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listCustomersMock.mockRejectedValue(new SiigoApiError(400, "bad_request: algo salió mal"));

    const result = await setup().tools.get("siigo_listar_clientes")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: bad_request: algo salió mal",
    );
  });
});

describe("siigo_buscar_cliente", () => {
  it("rejects when neither identificacion nor nombre is provided", async () => {
    const result = await setup().tools.get("siigo_buscar_cliente")!({});

    expect(result.isError).toBe(true);
    expect(listCustomersMock).not.toHaveBeenCalled();
  });

  it("searches by exact identification in a single call", async () => {
    listCustomersMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [{ id: "abc", identification: "900123456", name: ["Acme SAS"], active: true }],
    });

    const result = await setup().tools.get("siigo_buscar_cliente")!({ identificacion: "900123456" });

    expect(listCustomersMock).toHaveBeenCalledTimes(1);
    expect(listCustomersMock.mock.calls[0]?.[1]).toMatchObject({ identification: "900123456" });
    expect(result.content[0].text).toContain("Acme SAS");
  });

  it("paginates and filters by name client-side, stopping once the page limit is enough", async () => {
    listCustomersMock
      .mockResolvedValueOnce({
        pagination: { page: 1, page_size: 2, total_results: 4 },
        results: [
          { id: "1", identification: "1", name: ["Acme", "SAS"], active: true },
          { id: "2", identification: "2", name: ["Other Co"], active: true },
        ],
      })
      .mockResolvedValueOnce({
        pagination: { page: 2, page_size: 2, total_results: 4 },
        results: [
          { id: "3", identification: "3", name: ["Acme Two"], active: true },
          { id: "4", identification: "4", name: ["Zzz"], active: true },
        ],
      });

    const result = await setup().tools.get("siigo_buscar_cliente")!({ nombre: "acme" });

    expect(listCustomersMock).toHaveBeenCalledTimes(2);
    expect(result.structuredContent.results.map((c: { id: string }) => c.id)).toEqual(["1", "3"]);
    expect(result.structuredContent.truncated).toBe(false);
  });
});

describe("siigo_obtener_cliente", () => {
  it("returns the customer detail by id", async () => {
    getCustomerMock.mockResolvedValue({ id: "abc", identification: "1", name: ["Acme"], active: true });

    const result = await setup().tools.get("siigo_obtener_cliente")!({ id: "abc" });

    expect(getCustomerMock).toHaveBeenCalledWith(expect.anything(), "abc");
    expect(result.structuredContent.customer.id).toBe("abc");
  });
});

describe("siigo_crear_cliente", () => {
  const basePayload = {
    person_type: "Company" as const,
    id_type: "31",
    identification: "900123456",
    name: ["Acme SAS"],
    fiscal_responsibilities: [{ code: "R-99-PN" }],
    address: {
      address: "Calle 1 # 2-3",
      city: { country_code: "Co", state_code: "11", city_code: "11001" },
    },
    contacts: [{ first_name: "Ana" }],
  };

  it("creates the customer and reports success", async () => {
    createCustomerMock.mockResolvedValue({
      id: "new-id",
      identification: "900123456",
      name: ["Acme SAS"],
      active: true,
    });

    const result = await setup().tools.get("siigo_crear_cliente")!(basePayload);

    expect(createCustomerMock).toHaveBeenCalledWith(expect.anything(), basePayload);
    expect(result.content[0].text).toContain("✅ Cliente creado en Siigo");
    expect(result.structuredContent.customer.id).toBe("new-id");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createCustomerMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: falta la dirección"));

    const result = await setup().tools.get("siigo_crear_cliente")!(basePayload);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: falta la dirección",
    );
  });
});
