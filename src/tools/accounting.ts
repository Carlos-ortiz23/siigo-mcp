import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createJournal, getJournal, listJournals } from "../siigo/accounting";
import type { SiigoJournal } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { describePagination, paginationSchema, type SiigoPaginatedResponse } from "../utils/pagination";

function sumByMovement(journal: SiigoJournal, movement: "Debit" | "Credit"): number {
  return (journal.items ?? [])
    .filter((item) => item.account.movement === movement)
    .reduce((total, item) => total + item.value, 0);
}

function formatJournalSummaryLine(journal: SiigoJournal): string {
  const debit = sumByMovement(journal, "Debit");
  const credit = sumByMovement(journal, "Credit");
  return `- ${journal.name} | Fecha: ${journal.date} | Movimientos: ${journal.items?.length ?? 0} | Débito: ${debit} | Crédito: ${credit} | ID: ${journal.id}`;
}

function buildJournalListResult(response: SiigoPaginatedResponse<SiigoJournal>) {
  const lines = response.results.map(formatJournalSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron comprobantes contables con los filtros indicados."
      : `Se encontraron ${response.results.length} comprobante(s) contable(s) en esta página.`;

  return {
    content: [
      {
        type: "text" as const,
        text: [header, describePagination(response.pagination), ...lines].filter(Boolean).join("\n"),
      },
    ],
    structuredContent: {
      pagination: response.pagination ?? null,
      results: response.results,
    },
  };
}

export function registerAccountingTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_comprobantes_contables",
    {
      description:
        "Lista comprobantes contables (notas de contabilidad / journal entries) registrados en Siigo Colombia, con paginación y filtros (número/nombre del documento, rangos de fecha de creación/emisión/actualización). Cada resultado muestra el total debitado y acreditado. Para el detalle completo de las cuentas afectadas usa 'siigo_obtener_comprobante_contable'.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        name: z.string().optional().describe('Número/nombre completo del documento, ej. "CC-1-10".'),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        date_start: z.string().optional().describe("Fecha del comprobante desde (yyyy-MM-dd)."),
        date_end: z.string().optional().describe("Fecha del comprobante hasta (yyyy-MM-dd)."),
        updated_start: z.string().optional().describe("Fecha de actualización desde (yyyy-MM-dd)."),
        updated_end: z.string().optional().describe("Fecha de actualización hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listJournals(env, input);
        return buildJournalListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_comprobante_contable",
    {
      description:
        "Obtiene el detalle completo de un comprobante contable de Siigo a partir de su ID interno (UUID): cuentas afectadas, movimiento (débito/crédito), terceros, centros de costo y observaciones. Usa primero 'siigo_listar_comprobantes_contables' si no conoces el ID.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) del comprobante contable en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const journal = await getJournal(env, id);
        return {
          content: [{ type: "text" as const, text: formatJournalSummaryLine(journal) }],
          structuredContent: { journal },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_comprobante_contable",
    {
      description:
        "Crea un comprobante contable (nota de contabilidad / journal entry) NUEVO y REAL en Siigo Colombia. Esta operación es IRREVERSIBLE por MCP: registra movimientos contables en firme. Debes reunir explícitamente el ID del tipo de documento (/v1/document-types), la fecha, y al menos dos movimientos (items) donde cada uno indique la cuenta contable (código y si es débito o crédito), el tercero (identificación) y el valor. La suma de los débitos debe ser igual a la suma de los créditos (partida doble); esta tool valida ese balance ANTES de enviar el comprobante a Siigo y lo rechaza si no cuadra, en vez de adivinar cómo corregirlo. No uses esta tool si el usuario no ha confirmado explícitamente las cuentas y valores.",
      inputSchema: {
        document_id: z
          .number()
          .int()
          .describe("ID del tipo de documento de comprobante contable en Siigo (consulta /v1/document-types)."),
        date: z.string().min(1).describe("Fecha del comprobante, formato yyyy-MM-dd."),
        number: z.number().int().optional().describe("Consecutivo manual, si aplica."),
        currency_code: z.string().optional().describe('Código de moneda, ej. "USD". Si se omite, se usa la moneda local.'),
        exchange_rate: z.number().optional().describe("Tasa de cambio, requerida si currency_code no es la moneda local."),
        observations: z.string().optional().describe("Observaciones del comprobante."),
        items: z
          .array(
            z.object({
              account_code: z.string().min(1).describe("Código de la cuenta contable (PUC) afectada."),
              movement: z.enum(["Debit", "Credit"]).describe("Si el movimiento es débito o crédito."),
              customer_identification: z
                .string()
                .min(1)
                .describe("Identificación/NIT del tercero asociado al movimiento. Requerido por Siigo."),
              customer_branch_office: z.number().int().min(0).optional(),
              value: z.number().nonnegative().describe("Valor del movimiento."),
              description: z.string().optional(),
              cost_center: z.number().int().optional(),
              due: z
                .object({
                  prefix: z.string().optional(),
                  consecutive: z.number().int().optional(),
                  quote: z.number().int().optional(),
                  date: z.string().optional(),
                })
                .optional()
                .describe("Referencia a la factura/documento que este movimiento cruza, si aplica."),
              tax_id: z.number().int().optional().describe("ID del impuesto asociado, si aplica."),
              fixed_asset_id: z.number().int().optional().describe("ID del activo fijo asociado, si aplica."),
              product_code: z.string().optional().describe("Código de producto asociado, si el movimiento afecta inventario."),
              product_warehouse: z.number().int().optional(),
              product_quantity: z.number().optional(),
            }),
          )
          .min(2)
          .describe(
            "Movimientos del comprobante. Se requieren al menos dos (mínimo un débito y un crédito) para que la partida doble pueda cuadrar.",
          ),
      },
    },
    async ({ document_id, date, number, currency_code, exchange_rate, observations, items }) => {
      const totalDebit = items
        .filter((item) => item.movement === "Debit")
        .reduce((sum, item) => sum + item.value, 0);
      const totalCredit = items
        .filter((item) => item.movement === "Credit")
        .reduce((sum, item) => sum + item.value, 0);

      if (Math.abs(totalDebit - totalCredit) > 0.01) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `El comprobante no cuadra: total débito ${totalDebit} distinto de total crédito ${totalCredit}. Corrige los valores antes de crear el comprobante; esta tool no envía partidas descuadradas a Siigo.`,
            },
          ],
        };
      }

      try {
        const journal = await createJournal(env, {
          document: { id: document_id },
          date,
          number,
          currency: currency_code ? { code: currency_code, exchange_rate } : undefined,
          observations,
          items: items.map((item) => ({
            account: { code: item.account_code, movement: item.movement },
            customer: { identification: item.customer_identification, branch_office: item.customer_branch_office },
            value: item.value,
            description: item.description,
            cost_center: item.cost_center,
            due: item.due,
            tax: item.tax_id !== undefined ? { id: item.tax_id } : undefined,
            fixed_asset: item.fixed_asset_id !== undefined ? { id: item.fixed_asset_id } : undefined,
            product:
              item.product_code !== undefined
                ? { code: item.product_code, warehouse: item.product_warehouse, quantity: item.product_quantity }
                : undefined,
          })),
        });
        return {
          content: [
            {
              type: "text" as const,
              text: `✅ Comprobante contable creado en Siigo.\n${formatJournalSummaryLine(journal)}`,
            },
          ],
          structuredContent: { journal },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
