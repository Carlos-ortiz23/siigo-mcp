import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createProduct, getProduct, listProducts } from "../siigo/products";
import type { SiigoProduct } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import {
  collectAcrossPages,
  describePagination,
  MAX_SEARCH_PAGES,
  paginationSchema,
  type SiigoPaginatedResponse,
} from "../utils/pagination";

function formatProductSummaryLine(product: SiigoProduct): string {
  const estado = product.active === false ? "inactivo" : "activo";
  const inventario = product.stock_control
    ? `inventario controlado, ${product.available_quantity ?? "?"} disponibles`
    : "sin control de inventario";
  return `- ${product.name} | Código: ${product.code} | ID: ${product.id} | Estado: ${estado} | ${inventario}`;
}

function matchesProductName(product: SiigoProduct, needleLower: string): boolean {
  const name = product.name?.toLowerCase() ?? "";
  const reference = product.reference?.toLowerCase() ?? "";
  const description = product.description?.toLowerCase() ?? "";
  return name.includes(needleLower) || reference.includes(needleLower) || description.includes(needleLower);
}

function buildProductListResult(response: SiigoPaginatedResponse<SiigoProduct>) {
  const lines = response.results.map(formatProductSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron productos con los filtros indicados."
      : `Se encontraron ${response.results.length} producto(s) en esta página.`;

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

export function registerProductTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_productos",
    {
      description:
        "Lista productos/servicios registrados en Siigo Colombia, con paginación y filtros (código exacto, grupo/cuenta contable, tipo, control de inventario, activo/inactivo, hasta 20 IDs puntuales, rangos de fecha de creación/actualización). Devuelve también el estado de inventario cuando el producto lo controla.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        code: z.string().optional().describe("Código exacto del producto."),
        account_group: z.number().int().optional().describe("ID del grupo/cuenta contable del producto."),
        type: z
          .string()
          .optional()
          .describe('Tipo de producto en Siigo (valores documentados: "Product", "Service", "Combo").'),
        stock_control: z.boolean().optional().describe("Filtra productos con (true) o sin (false) control de inventario."),
        active: z.boolean().optional().describe("true = solo activos, false = solo inactivos."),
        ids: z
          .array(z.string())
          .max(20)
          .optional()
          .describe("Hasta 20 IDs (UUID) de producto para traer puntualmente."),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        updated_start: z.string().optional().describe("Fecha de actualización desde (yyyy-MM-dd)."),
        updated_end: z.string().optional().describe("Fecha de actualización hasta (yyyy-MM-dd)."),
        date_start: z.string().optional().describe("Fecha (general) desde (yyyy-MM-dd)."),
        date_end: z.string().optional().describe("Fecha (general) hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listProducts(env, input);
        return buildProductListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_buscar_producto",
    {
      description:
        "Busca un producto en Siigo por código exacto y/o por texto contenido en el nombre, la referencia o la descripción (coincidencia aproximada, sin distinguir mayúsculas). Siigo no documenta un filtro de nombre para productos, así que la búsqueda por nombre recorre varias páginas del listado y filtra en memoria hasta un límite de páginas; si el límite se alcanza, la respuesta lo indica explícitamente en vez de asumir que no hay más coincidencias. Usa esta tool cuando no conozcas el ID interno del producto.",
      inputSchema: {
        codigo: z.string().optional().describe("Código exacto del producto a buscar."),
        nombre: z
          .string()
          .optional()
          .describe("Texto a buscar dentro del nombre, referencia o descripción del producto."),
        solo_activos: z.boolean().optional().describe("Si es true, limita la búsqueda a productos activos."),
        max_resultados: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Máximo de coincidencias a devolver al buscar por nombre. Por defecto 20."),
      },
    },
    async ({ codigo, nombre, solo_activos, max_resultados }) => {
      try {
        if (!codigo && !nombre) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Debes indicar 'codigo' o 'nombre' para buscar un producto.",
              },
            ],
          };
        }

        if (codigo) {
          const response = await listProducts(env, { code: codigo, active: solo_activos });
          return buildProductListResult(response);
        }

        const limit = max_resultados ?? 20;
        const needle = nombre!.toLowerCase();

        const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoProduct>(
          (page) => listProducts(env, { page, active: solo_activos }),
          {
            shouldStop: (collected) =>
              collected.filter((product) => matchesProductName(product, needle)).length >= limit,
          },
        );

        const matches = items.filter((product) => matchesProductName(product, needle)).slice(0, limit);

        const header =
          matches.length === 0
            ? `No se encontraron productos cuyo nombre/referencia/descripción contenga "${nombre}" en las ${pagesFetched} página(s) revisadas.`
            : `Se encontraron ${matches.length} producto(s) que coinciden con "${nombre}" (revisando ${pagesFetched} página(s) del listado).`;

        const warning = truncated
          ? `Aviso: se alcanzó el límite de ${MAX_SEARCH_PAGES} páginas revisadas; pueden existir más coincidencias no exploradas. Refina la búsqueda o usa 'siigo_listar_productos' con más filtros.`
          : undefined;

        return {
          content: [
            {
              type: "text" as const,
              text: [header, warning, ...matches.map(formatProductSummaryLine)].filter(Boolean).join("\n"),
            },
          ],
          structuredContent: { results: matches, truncated },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_obtener_producto",
    {
      description:
        "Obtiene el detalle completo de un producto de Siigo a partir de su ID interno (UUID), incluyendo precios, impuestos e inventario por bodega si aplica. Si no conoces el ID, usa primero 'siigo_buscar_producto'.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) del producto en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const product = await getProduct(env, id);
        return {
          content: [{ type: "text" as const, text: formatProductSummaryLine(product) }],
          structuredContent: { product },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_producto",
    {
      description:
        "Crea un producto o servicio NUEVO y REAL en el catálogo de Siigo Colombia. Esta operación queda registrada permanentemente; no es una simulación. Debes reunir explícitamente el código único del producto, el nombre y el ID del grupo/cuenta contable (account_group, consulta la configuración contable de la empresa en Siigo) antes de llamar a esta tool. No la uses si el usuario no ha confirmado estos datos.",
      inputSchema: {
        code: z
          .string()
          .min(1)
          .max(30)
          .describe("Código único del producto, alfanumérico, sin espacios, máximo 30 caracteres."),
        name: z.string().min(1).max(100).describe("Nombre del producto, máximo 100 caracteres."),
        account_group: z
          .number()
          .int()
          .describe("ID del grupo/cuenta contable del producto en Siigo. Debe existir y estar activo."),
        type: z
          .enum(["Product", "Service", "Combo"])
          .optional()
          .describe('Tipo de producto. Si se omite, Siigo asume "Product".'),
        stock_control: z
          .boolean()
          .optional()
          .describe("Si controla inventario. Si se omite, Siigo asume false."),
        active: z.boolean().optional().describe("Si se omite, Siigo crea el producto como activo."),
        tax_classification: z
          .enum(["Taxed", "Exempt", "Excluded"])
          .optional()
          .describe('Clasificación tributaria. Si se omite, Siigo asume "Taxed".'),
        tax_included: z.boolean().optional().describe("Si el precio ya incluye impuestos. Por defecto false."),
        tax_consumption_value: z.number().optional().describe("Valor del impuesto al consumo, si aplica."),
        taxes: z.array(z.object({ id: z.number().int() })).optional().describe("IDs de impuestos aplicables (consulta el catálogo de impuestos de la empresa en Siigo)."),
        prices: z
          .array(
            z.object({
              currency_code: z.string().optional(),
              price_list: z.array(z.object({ position: z.number().int().optional(), name: z.string().optional(), value: z.number() })),
            }),
          )
          .optional()
          .describe("Listas de precios del producto."),
        unit: z.object({ code: z.string().optional(), name: z.string().optional() }).optional(),
        reference: z.string().optional().describe("Referencia interna del producto."),
        description: z.string().optional(),
        additional_fields: z
          .object({
            barcode: z.string().optional(),
            brand: z.string().optional(),
            tariff: z.string().optional(),
            model: z.string().optional(),
          })
          .optional(),
      },
    },
    async (input) => {
      try {
        const product = await createProduct(env, input);
        return {
          content: [
            { type: "text" as const, text: `✅ Producto creado en Siigo.\n${formatProductSummaryLine(product)}` },
          ],
          structuredContent: { product },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
