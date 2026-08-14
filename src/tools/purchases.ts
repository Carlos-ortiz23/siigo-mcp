import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getPurchase, listPurchases } from "../siigo/purchases";
import type { SiigoPurchase } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { describePagination, paginationSchema, type SiigoPaginatedResponse } from "../utils/pagination";

function formatPurchaseSummaryLine(purchase: SiigoPurchase): string {
  return `- ${purchase.name ?? purchase.id} | Fecha: ${purchase.date} | Proveedor: ${purchase.supplier.identification} | Total: ${purchase.total} | Saldo: ${purchase.balance ?? 0} | ID: ${purchase.id}`;
}

function buildPurchaseListResult(response: SiigoPaginatedResponse<SiigoPurchase>) {
  const lines = response.results.map(formatPurchaseSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron compras con los filtros indicados."
      : `Se encontraron ${response.results.length} compra(s) en esta página.`;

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

export function registerPurchaseTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_compras",
    {
      description:
        "Lista compras/facturas de proveedor registradas en Siigo Colombia, con paginación y filtros (tipo de documento, identificación del proveedor, rangos de fecha de creación/emisión/actualización). " +
        "Nota de confiabilidad: la documentación pública de Siigo no expone la página del endpoint de listado de compras (solo confirma la creación y la consulta por ID), así que estos filtros están inferidos por analogía con el resto de la API y podrían no tener efecto exacto; el resultado siempre refleja fielmente lo que Siigo responda. Para el detalle completo de una compra usa 'siigo_obtener_compra'.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        document_id: z
          .number()
          .int()
          .optional()
          .describe("ID del tipo de documento en Siigo (consulta /v1/document-types)."),
        supplier_identification: z
          .string()
          .optional()
          .describe("Identificación/NIT exacto del proveedor para filtrar sus compras."),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        date_start: z.string().optional().describe("Fecha de la compra desde (yyyy-MM-dd)."),
        date_end: z.string().optional().describe("Fecha de la compra hasta (yyyy-MM-dd)."),
        updated_start: z.string().optional().describe("Fecha de actualización desde (yyyy-MM-dd)."),
        updated_end: z.string().optional().describe("Fecha de actualización hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listPurchases(env, input);
        return buildPurchaseListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_compra",
    {
      description:
        "Obtiene el detalle completo de una compra/factura de proveedor en Siigo a partir de su ID interno (UUID): items, pagos, proveedor, factura del proveedor y total/saldo. Usa primero 'siigo_listar_compras' si no conoces el ID.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) de la compra en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const purchase = await getPurchase(env, id);
        return {
          content: [{ type: "text" as const, text: formatPurchaseSummaryLine(purchase) }],
          structuredContent: { purchase },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
