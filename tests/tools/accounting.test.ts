import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerAccountingTools } from "../../src/tools/accounting";
import { SiigoApiError } from "../../src/utils/errors";
import { createTestEnv } from "../test-env";

const listJournalsMock = vi.fn();
const getJournalMock = vi.fn();
const createJournalMock = vi.fn();

vi.mock("../../src/siigo/accounting", () => ({
  listJournals: (...args: unknown[]) => listJournalsMock(...args),
  getJournal: (...args: unknown[]) => getJournalMock(...args),
  createJournal: (...args: unknown[]) => createJournalMock(...args),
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
  registerAccountingTools(server as never, createTestEnv());
  return server;
}

beforeEach(() => {
  listJournalsMock.mockReset();
  getJournalMock.mockReset();
  createJournalMock.mockReset();
});

describe("siigo_listar_comprobantes_contables", () => {
  it("sums debit and credit movements per journal", async () => {
    listJournalsMock.mockResolvedValue({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        {
          id: "jrn-1",
          document: { id: 60 },
          name: "CC-1-10",
          date: "2026-02-10",
          items: [
            { account: { code: "110505", movement: "Debit" }, value: 100000 },
            { account: { code: "410506", movement: "Credit" }, value: 100000 },
          ],
        },
      ],
    });

    const result = await setup().tools.get("siigo_listar_comprobantes_contables")!({});

    expect(result.content[0].text).toContain("CC-1-10");
    expect(result.content[0].text).toContain("Débito: 100000");
    expect(result.content[0].text).toContain("Crédito: 100000");
    expect(result.structuredContent.results).toHaveLength(1);
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    listJournalsMock.mockRejectedValue(new SiigoApiError(400, "bad_request: filtro inválido"));

    const result = await setup().tools.get("siigo_listar_comprobantes_contables")!({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: bad_request: filtro inválido",
    );
  });
});

describe("siigo_obtener_comprobante_contable", () => {
  it("returns the journal detail by id", async () => {
    getJournalMock.mockResolvedValue({
      id: "jrn-1",
      document: { id: 60 },
      name: "CC-1-10",
      date: "2026-02-10",
      items: [],
    });

    const result = await setup().tools.get("siigo_obtener_comprobante_contable")!({ id: "jrn-1" });

    expect(getJournalMock).toHaveBeenCalledWith(expect.anything(), "jrn-1");
    expect(result.structuredContent.journal.id).toBe("jrn-1");
  });
});

describe("siigo_crear_comprobante_contable", () => {
  const balancedItems = [
    { account_code: "110505", movement: "Debit" as const, customer_identification: "900123456", value: 100000 },
    { account_code: "410506", movement: "Credit" as const, customer_identification: "900123456", value: 100000 },
  ];

  it("rejects an unbalanced journal without calling Siigo", async () => {
    const result = await setup().tools.get("siigo_crear_comprobante_contable")!({
      document_id: 60,
      date: "2026-02-10",
      items: [
        { account_code: "110505", movement: "Debit", customer_identification: "900123456", value: 100000 },
        { account_code: "410506", movement: "Credit", customer_identification: "900123456", value: 90000 },
      ],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("no cuadra");
    expect(createJournalMock).not.toHaveBeenCalled();
  });

  it("creates a balanced journal and reports success", async () => {
    createJournalMock.mockResolvedValue({
      id: "jrn-new",
      document: { id: 60 },
      name: "CC-1-11",
      date: "2026-02-10",
      items: balancedItems.map((item) => ({
        account: { code: item.account_code, movement: item.movement },
        value: item.value,
      })),
    });

    const result = await setup().tools.get("siigo_crear_comprobante_contable")!({
      document_id: 60,
      date: "2026-02-10",
      items: balancedItems,
    });

    expect(createJournalMock).toHaveBeenCalledTimes(1);
    const payload = createJournalMock.mock.calls[0]?.[1];
    expect(payload.items[0].account).toEqual({ code: "110505", movement: "Debit" });
    expect(payload.items[0].customer).toEqual({ identification: "900123456", branch_office: undefined });
    expect(result.content[0].text).toContain("✅ Comprobante contable creado en Siigo");
    expect(result.structuredContent.journal.id).toBe("jrn-new");
  });

  it("converts a SiigoApiError into a readable tool error", async () => {
    createJournalMock.mockRejectedValue(new SiigoApiError(400, "invalid_request: cuenta inexistente"));

    const result = await setup().tools.get("siigo_crear_comprobante_contable")!({
      document_id: 60,
      date: "2026-02-10",
      items: balancedItems,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "Siigo rechazó la solicitud. Código: 400. Detalle: invalid_request: cuenta inexistente",
    );
  });
});
