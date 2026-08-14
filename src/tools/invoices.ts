import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createInvoice, getInvoice, listInvoices } from "../siigo/invoices";
import type { SiigoInvoice } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { describePagination, paginationSchema, type SiigoPaginatedResponse } from "../utils/pagination";

function formatInvoiceSummaryLine(invoice: SiigoInvoice): string {
  const estado = invoice.annulled ? "anulada" : "vigente";
  return `- ${invoice.name} | Fecha: ${invoice.date} | Cliente: ${invoice.customer.identification} | Total: ${invoice.total} | Saldo: ${invoice.balance ?? 0} | Estado: ${estado} | ID: ${invoice.id}`;
}

function buildInvoiceListResult(response: SiigoPaginatedResponse<SiigoInvoice>) {
  const lines = response.results.map(formatInvoiceSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron facturas con los filtros indicados."
      : `Se encontraron ${response.results.length} factura(s) en esta página.`;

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

export function registerInvoiceTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_facturas",
    {
      description:
        "Lista facturas de venta emitidas en Siigo Colombia, con paginación y filtros (tipo de documento, identificación y sucursal del cliente, número/nombre del documento, rangos de fecha de creación/emisión/actualización). Cada resultado incluye total, saldo pendiente y si fue anulada. Para el detalle completo de una factura (items, pagos, impuestos) usa 'siigo_obtener_factura'.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        document_id: z
          .number()
          .int()
          .optional()
          .describe("ID del tipo de documento en Siigo (consulta /v1/document-types), no el número de factura."),
        customer_identification: z
          .string()
          .optional()
          .describe("Identificación/NIT exacto del cliente para filtrar sus facturas."),
        customer_branch_office: z.number().int().min(0).optional().describe("Sucursal del cliente."),
        name: z.string().optional().describe('Número/nombre completo del documento, ej. "FV-003-457".'),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        date_start: z.string().optional().describe("Fecha de emisión de la factura desde (yyyy-MM-dd)."),
        date_end: z.string().optional().describe("Fecha de emisión de la factura hasta (yyyy-MM-dd)."),
        updated_start: z.string().optional().describe("Fecha de actualización desde (yyyy-MM-dd)."),
        updated_end: z.string().optional().describe("Fecha de actualización hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listInvoices(env, input);
        return buildInvoiceListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_factura",
    {
      description:
        "Obtiene el detalle completo de una factura de venta de Siigo a partir de su ID interno (UUID): items facturados, impuestos, pagos, centro de costo, moneda y total/saldo. Usa primero 'siigo_listar_facturas' si no conoces el ID.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) de la factura en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const invoice = await getInvoice(env, id);
        return {
          content: [{ type: "text" as const, text: formatInvoiceSummaryLine(invoice) }],
          structuredContent: { invoice },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_factura",
    {
      description:
        "Crea una factura de venta NUEVA y REAL en Siigo Colombia. Esta operación es IRREVERSIBLE por MCP: genera un documento contable/fiscal en firme y, si se solicita explícitamente, la timbra ante la DIAN (electrónica) y/o la envía por correo al cliente. Por defecto esta tool NUNCA envía a la DIAN ni por correo — solo lo hace si 'enviar_a_dian' o 'enviar_por_email' se pasan como true explícitamente. Debes reunir el ID del tipo de documento (/v1/document-types), la fecha, la identificación del cliente existente, el ID del vendedor (/v1/users), al menos un ítem con código/cantidad/precio y al menos un pago con un medio de pago existente (/v1/payment-types), antes de llamar a esta tool. No la uses si el usuario no ha confirmado explícitamente todos estos datos.",
      inputSchema: {
        document_id: z
          .number()
          .int()
          .describe("ID del tipo de documento de factura en Siigo (consulta /v1/document-types)."),
        date: z
          .string()
          .min(1)
          .describe(
            "Fecha de la factura, formato yyyy-MM-dd. Para documentos electrónicos no puede ser anterior a hoy.",
          ),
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
        seller: z.number().int().describe("ID del vendedor en Siigo (consulta /v1/users). Requerido por Siigo."),
        number: z.number().int().optional().describe("Consecutivo manual, si aplica. Debe ser único si se envía."),
        cost_center: z.number().int().optional().describe("ID del centro de costo, si la empresa los usa."),
        currency_code: z
          .string()
          .optional()
          .describe('Código de moneda, ej. "USD". Si se omite, se factura en la moneda local.'),
        exchange_rate: z.number().optional().describe("Tasa de cambio, requerida si currency_code no es la moneda local."),
        observations: z.string().max(4000).optional().describe("Observaciones del documento, máximo 4000 caracteres."),
        items: z
          .array(
            z.object({
              code: z.string().min(1).describe("Código del producto/servicio en Siigo."),
              description: z.string().optional(),
              quantity: z.number().positive().describe("Cantidad, máximo 2 decimales según Siigo."),
              price: z.number().nonnegative().describe("Precio unitario, máximo 6 decimales según Siigo."),
              discount: z.number().optional(),
              taxes: z.array(z.object({ id: z.number().int() })).optional().describe("IDs de impuestos aplicables al ítem."),
              seller: z.number().int().optional(),
              warehouse: z.number().int().optional(),
            }),
          )
          .min(1)
          .describe("Al menos un ítem facturado. Requerido por Siigo."),
        payments: z
          .array(
            z.object({
              id: z
                .number()
                .int()
                .describe("ID del medio de pago en Siigo (consulta /v1/payment-types). Debe existir y estar activo."),
              value: z.number().nonnegative(),
              due_date: z
                .string()
                .optional()
                .describe("Fecha de vencimiento (yyyy-MM-dd), requerida si el medio de pago tiene plazo."),
            }),
          )
          .min(1)
          .describe("Al menos un pago. Requerido por Siigo."),
        enviar_a_dian: z
          .boolean()
          .optional()
          .describe(
            "Si es true, envía la factura a la DIAN para timbrado electrónico REAL e IRREVERSIBLE. Por defecto false: nunca se envía a menos que se indique explícitamente true.",
          ),
        enviar_por_email: z
          .boolean()
          .optional()
          .describe(
            "Si es true, Siigo envía la factura por correo al cliente. Por defecto false: nunca se envía a menos que se indique explícitamente true.",
          ),
      },
    },
    async ({
      document_id,
      date,
      customer_identification,
      customer_branch_office,
      seller,
      number,
      cost_center,
      currency_code,
      exchange_rate,
      observations,
      items,
      payments,
      enviar_a_dian,
      enviar_por_email,
    }) => {
      try {
        const invoice = await createInvoice(env, {
          document: { id: document_id },
          date,
          customer: { identification: customer_identification, branch_office: customer_branch_office },
          seller,
          number,
          cost_center,
          currency: currency_code ? { code: currency_code, exchange_rate } : undefined,
          observations,
          items,
          payments,
          stamp: { send: enviar_a_dian ?? false },
          mail: { send: enviar_por_email ?? false },
        });
        return {
          content: [
            { type: "text" as const, text: `✅ Factura creada en Siigo.\n${formatInvoiceSummaryLine(invoice)}` },
          ],
          structuredContent: { invoice },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
