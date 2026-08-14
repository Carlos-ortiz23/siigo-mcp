import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createReceipt, getReceipt, listReceipts } from "../siigo/receipts";
import type { SiigoVoucher } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { describePagination, paginationSchema, type SiigoPaginatedResponse } from "../utils/pagination";

function formatReceiptSummaryLine(receipt: SiigoVoucher): string {
  const total = receipt.total ?? receipt.payment?.value ?? "?";
  return `- ${receipt.name ?? receipt.id} | Fecha: ${receipt.date} | Cliente: ${receipt.customer.identification} | Tipo: ${receipt.type ?? "?"} | Total: ${total} | ID: ${receipt.id}`;
}

function buildReceiptListResult(response: SiigoPaginatedResponse<SiigoVoucher>) {
  const lines = response.results.map(formatReceiptSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron recibos de caja con los filtros indicados."
      : `Se encontraron ${response.results.length} recibo(s) de caja en esta página.`;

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

export function registerReceiptTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_recibos_caja",
    {
      description:
        "Lista recibos de caja (pagos/abonos recibidos de clientes) registrados en Siigo Colombia, con paginación y filtros (identificación del cliente, rango de fecha de creación/emisión). " +
        "Nota de confiabilidad: la documentación pública de Siigo solo confirma la creación de recibos de caja (POST /v1/vouchers); el listado y la consulta por ID de este recurso no aparecen documentados públicamente, así que esta tool sigue el mismo patrón del resto de la API pero puede fallar si Siigo no expone estas rutas para tu cuenta — en ese caso la tool reporta el error de Siigo tal cual, sin inventar datos. Para el detalle completo usa 'siigo_obtener_recibo_caja'.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        customer_identification: z
          .string()
          .optional()
          .describe("Identificación/NIT exacto del cliente para filtrar sus recibos de caja."),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        date_start: z.string().optional().describe("Fecha del recibo desde (yyyy-MM-dd)."),
        date_end: z.string().optional().describe("Fecha del recibo hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listReceipts(env, input);
        return buildReceiptListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_recibo_caja",
    {
      description:
        "Obtiene el detalle completo de un recibo de caja de Siigo a partir de su ID interno (UUID): cliente, tipo (abono a deuda o anticipo), facturas aplicadas y valor. Usa primero 'siigo_listar_recibos_caja' si no conoces el ID. Ver la nota de confiabilidad de esa tool: la consulta por ID de este recurso no está documentada públicamente por Siigo.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) del recibo de caja en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const receipt = await getReceipt(env, id);
        return {
          content: [{ type: "text" as const, text: formatReceiptSummaryLine(receipt) }],
          structuredContent: { receipt },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_recibo_caja",
    {
      description:
        "Crea un recibo de caja NUEVO y REAL en Siigo Colombia (registro de un pago recibido de un cliente, ya sea abono a una factura existente o anticipo). Esta operación es IRREVERSIBLE por MCP: queda registrada en la contabilidad y afecta el saldo de las facturas indicadas. Debes reunir explícitamente el ID del tipo de documento (/v1/document-types), la fecha, la identificación del cliente, el tipo de recibo ('DebtPayment' = abono a deuda o 'AdvancePayment' = anticipo), el medio de pago (/v1/payment-types) y su valor. Si el tipo es 'DebtPayment', además debes indicar qué factura(s) se están abonando en 'items'. No uses esta tool si el usuario no ha confirmado explícitamente estos datos.",
      inputSchema: {
        document_id: z
          .number()
          .int()
          .describe("ID del tipo de documento de recibo de caja en Siigo (consulta /v1/document-types)."),
        date: z.string().min(1).describe("Fecha del recibo, formato yyyy-MM-dd."),
        type: z
          .enum(["DebtPayment", "AdvancePayment"])
          .describe("'DebtPayment' = abono a una factura existente. 'AdvancePayment' = anticipo del cliente."),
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
        payment_id: z
          .number()
          .int()
          .describe("ID del medio de pago en Siigo (consulta /v1/payment-types). Debe existir y estar activo."),
        payment_value: z.number().nonnegative().describe("Valor total recibido."),
        items: z
          .array(
            z.object({
              due: z.object({
                prefix: z.string().optional().describe("Prefijo de la factura a abonar."),
                consecutive: z.number().int().optional().describe("Número/consecutivo de la factura a abonar."),
                quote: z.number().int().optional().describe("Número de cuota, si la factura tiene plan de pagos."),
              }),
              value: z.number().nonnegative().describe("Valor abonado a esta factura/cuota."),
            }),
          )
          .optional()
          .describe(
            "Facturas a las que se aplica el abono. Requerido cuando 'type' es 'DebtPayment'; se ignora si 'type' es 'AdvancePayment'.",
          ),
      },
    },
    async ({
      document_id,
      date,
      type,
      customer_identification,
      customer_branch_office,
      payment_id,
      payment_value,
      items,
    }) => {
      if (type === "DebtPayment" && (!items || items.length === 0)) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text:
                "Debes indicar al menos un elemento en 'items' (la factura a abonar) cuando 'type' es 'DebtPayment'.",
            },
          ],
        };
      }

      try {
        const receipt = await createReceipt(env, {
          document: { id: document_id },
          date,
          type,
          customer: { identification: customer_identification, branch_office: customer_branch_office },
          payment: { id: payment_id, value: payment_value },
          items,
        });
        return {
          content: [
            { type: "text" as const, text: `✅ Recibo de caja creado en Siigo.\n${formatReceiptSummaryLine(receipt)}` },
          ],
          structuredContent: { receipt },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
