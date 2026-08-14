import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createQuotation, getQuotation, listQuotations } from "../siigo/quotations";
import type { SiigoQuotation } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { describePagination, paginationSchema, type SiigoPaginatedResponse } from "../utils/pagination";

function formatQuotationSummaryLine(quotation: SiigoQuotation): string {
  return `- ${quotation.name} | Fecha: ${quotation.date} | Cliente: ${quotation.customer.identification} | Total: ${quotation.total ?? "?"} | ID: ${quotation.id}`;
}

function buildQuotationListResult(response: SiigoPaginatedResponse<SiigoQuotation>) {
  const lines = response.results.map(formatQuotationSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron cotizaciones con los filtros indicados."
      : `Se encontraron ${response.results.length} cotización(es) en esta página.`;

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

export function registerQuotationTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_cotizaciones",
    {
      description:
        "Lista cotizaciones registradas en Siigo Colombia, con paginación y filtros (número/nombre del documento, identificación y sucursal del cliente, rango de fecha de creación). Para el detalle completo (items, vendedor, moneda) usa 'siigo_obtener_cotizacion'.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        name: z.string().optional().describe('Número/nombre completo del documento, ej. "COT-1-25".'),
        customer_identification: z
          .string()
          .optional()
          .describe("Identificación/NIT exacto del cliente para filtrar sus cotizaciones."),
        customer_branch_office: z.number().int().min(0).optional().describe("Sucursal del cliente."),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listQuotations(env, input);
        return buildQuotationListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_cotizacion",
    {
      description:
        "Obtiene el detalle completo de una cotización de Siigo a partir de su ID interno (UUID): items cotizados, vendedor, centro de costo, moneda y total. Usa primero 'siigo_listar_cotizaciones' si no conoces el ID.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) de la cotización en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const quotation = await getQuotation(env, id);
        return {
          content: [{ type: "text" as const, text: formatQuotationSummaryLine(quotation) }],
          structuredContent: { quotation },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_cotizacion",
    {
      description:
        "Crea una cotización NUEVA y REAL en Siigo Colombia para un cliente existente. Es un documento comercial (no contable) pero queda registrado permanentemente en Siigo; no es una simulación. Debes reunir explícitamente el ID del tipo de documento (consulta /v1/document-types), la fecha, la identificación del cliente (debe existir en Siigo) y al menos un ítem con código, cantidad y precio, antes de llamar a esta tool. No la uses si el usuario no ha confirmado estos datos.",
      inputSchema: {
        document_id: z
          .number()
          .int()
          .describe("ID del tipo de documento de cotización en Siigo (consulta /v1/document-types)."),
        date: z.string().min(1).describe("Fecha de la cotización, formato yyyy-MM-dd."),
        customer_identification: z
          .string()
          .min(1)
          .describe("Identificación/NIT exacto del cliente. Debe existir y estar activo en Siigo."),
        customer_branch_office: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Sucursal del cliente. Si se omite, Siigo asume 0."),
        cost_center: z.number().int().optional().describe("ID del centro de costo, si la empresa los usa."),
        currency_code: z.string().optional().describe('Código de moneda, ej. "COP" o "USD". Por defecto la moneda local.'),
        exchange_rate: z.number().optional().describe("Tasa de cambio, requerida si currency_code no es la moneda local."),
        seller: z.number().int().optional().describe("ID del vendedor en Siigo (consulta /v1/users), si aplica."),
        items: z
          .array(
            z.object({
              code: z.string().min(1).describe("Código del producto/servicio en Siigo."),
              description: z.string().optional(),
              quantity: z.number().positive().describe("Cantidad, máximo 2 decimales según Siigo."),
              price: z.number().nonnegative().describe("Precio unitario, máximo 6 decimales según Siigo."),
              discount: z.number().optional().describe("Descuento del ítem, si aplica."),
              taxes: z.array(z.object({ id: z.number().int() })).optional().describe("IDs de impuestos aplicables al ítem."),
            }),
          )
          .min(1)
          .describe("Al menos un ítem cotizado. Requerido por Siigo."),
      },
    },
    async ({ document_id, date, customer_identification, customer_branch_office, cost_center, currency_code, exchange_rate, seller, items }) => {
      try {
        const quotation = await createQuotation(env, {
          document: { id: document_id },
          date,
          customer: { identification: customer_identification, branch_office: customer_branch_office },
          cost_center,
          currency: currency_code ? { code: currency_code, exchange_rate } : undefined,
          seller,
          items,
        });
        return {
          content: [
            { type: "text" as const, text: `✅ Cotización creada en Siigo.\n${formatQuotationSummaryLine(quotation)}` },
          ],
          structuredContent: { quotation },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
