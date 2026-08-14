import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createCustomer, getCustomer, listCustomers } from "../siigo/customers";
import type { SiigoCustomer } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import {
  collectAcrossPages,
  describePagination,
  MAX_SEARCH_PAGES,
  paginationSchema,
  type SiigoPaginatedResponse,
} from "../utils/pagination";

function formatCustomerName(customer: SiigoCustomer): string {
  return Array.isArray(customer.name)
    ? customer.name.filter(Boolean).join(" ")
    : String(customer.name ?? "(sin nombre)");
}

function formatCustomerSummaryLine(customer: SiigoCustomer): string {
  const name = formatCustomerName(customer);
  const estado = customer.active === false ? "inactivo" : "activo";
  return `- ${name} | Identificación: ${customer.identification} | ID: ${customer.id} | Estado: ${estado}`;
}

function matchesCustomerName(customer: SiigoCustomer, needleLower: string): boolean {
  const name = formatCustomerName(customer).toLowerCase();
  const commercial = (customer.commercial_name ?? "").toLowerCase();
  return name.includes(needleLower) || commercial.includes(needleLower);
}

function buildCustomerListResult(response: SiigoPaginatedResponse<SiigoCustomer>) {
  const lines = response.results.map(formatCustomerSummaryLine);
  const header =
    response.results.length === 0
      ? "No se encontraron clientes con los filtros indicados."
      : `Se encontraron ${response.results.length} cliente(s) en esta página.`;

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

export function registerCustomerTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_listar_clientes",
    {
      description:
        "Lista clientes/terceros registrados en Siigo Colombia, con paginación y filtros (identificación exacta, sucursal, activo/inactivo, tipo de tercero, persona natural o jurídica, rangos de fecha de creación/actualización). Útil para explorar o auditar la cartera de clientes por lotes.",
      inputSchema: {
        page: paginationSchema.page,
        page_size: paginationSchema.page_size,
        identification: z.string().optional().describe("Filtra por número de identificación/NIT exacto."),
        branch_office: z.number().int().min(0).optional().describe("Número de sucursal (0 = principal)."),
        active: z.boolean().optional().describe("true = solo clientes activos, false = solo inactivos."),
        type: z.enum(["Customer", "Supplier", "Other"]).optional().describe("Tipo de tercero en Siigo."),
        person_type: z.enum(["Person", "Company"]).optional().describe("Persona natural o jurídica."),
        created_start: z.string().optional().describe("Fecha de creación desde (yyyy-MM-dd)."),
        created_end: z.string().optional().describe("Fecha de creación hasta (yyyy-MM-dd)."),
        updated_start: z.string().optional().describe("Fecha de actualización desde (yyyy-MM-dd)."),
        updated_end: z.string().optional().describe("Fecha de actualización hasta (yyyy-MM-dd)."),
      },
    },
    async (input) => {
      try {
        const response = await listCustomers(env, input);
        return buildCustomerListResult(response);
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_buscar_cliente",
    {
      description:
        "Busca un cliente/tercero en Siigo por número de identificación (NIT/cédula, coincidencia exacta) y/o por texto contenido en el nombre (coincidencia aproximada, sin distinguir mayúsculas). Siigo no documenta un filtro de nombre para clientes, así que la búsqueda por nombre recorre varias páginas del listado y filtra en memoria hasta un límite de páginas; si el límite se alcanza, la respuesta lo indica explícitamente en vez de asumir que no hay más coincidencias. Usa esta tool cuando no conozcas el ID interno del cliente.",
      inputSchema: {
        identificacion: z.string().optional().describe("Número de identificación/NIT exacto a buscar."),
        nombre: z
          .string()
          .optional()
          .describe("Texto a buscar dentro del nombre o nombre comercial del cliente."),
        solo_activos: z.boolean().optional().describe("Si es true, limita la búsqueda a clientes activos."),
        max_resultados: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Máximo de coincidencias a devolver al buscar por nombre. Por defecto 20."),
      },
    },
    async ({ identificacion, nombre, solo_activos, max_resultados }) => {
      try {
        if (!identificacion && !nombre) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Debes indicar 'identificacion' o 'nombre' para buscar un cliente.",
              },
            ],
          };
        }

        if (identificacion) {
          const response = await listCustomers(env, {
            identification: identificacion,
            active: solo_activos,
          });
          return buildCustomerListResult(response);
        }

        const limit = max_resultados ?? 20;
        const needle = nombre!.toLowerCase();

        const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoCustomer>(
          (page) => listCustomers(env, { page, active: solo_activos }),
          {
            shouldStop: (collected) =>
              collected.filter((customer) => matchesCustomerName(customer, needle)).length >= limit,
          },
        );

        const matches = items.filter((customer) => matchesCustomerName(customer, needle)).slice(0, limit);

        const header =
          matches.length === 0
            ? `No se encontraron clientes cuyo nombre contenga "${nombre}" en las ${pagesFetched} página(s) revisadas.`
            : `Se encontraron ${matches.length} cliente(s) cuyo nombre contiene "${nombre}" (revisando ${pagesFetched} página(s) del listado).`;

        const warning = truncated
          ? `Aviso: se alcanzó el límite de ${MAX_SEARCH_PAGES} páginas revisadas; pueden existir más coincidencias no exploradas. Refina la búsqueda o usa 'siigo_listar_clientes' con más filtros.`
          : undefined;

        return {
          content: [
            {
              type: "text" as const,
              text: [header, warning, ...matches.map(formatCustomerSummaryLine)].filter(Boolean).join("\n"),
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
    "siigo_obtener_cliente",
    {
      description:
        "Obtiene el detalle completo de un cliente/tercero de Siigo a partir de su ID interno (UUID). Si no conoces el ID, usa primero 'siigo_buscar_cliente'.",
      inputSchema: {
        id: z.string().min(1).describe("ID interno (UUID) del cliente en Siigo."),
      },
    },
    async ({ id }) => {
      try {
        const customer = await getCustomer(env, id);
        return {
          content: [{ type: "text" as const, text: formatCustomerSummaryLine(customer) }],
          structuredContent: { customer },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_crear_cliente",
    {
      description:
        "Crea un cliente/tercero NUEVO y REAL en Siigo Colombia. Esta operación queda registrada permanentemente en la contabilidad de la empresa; no es una simulación. Debes reunir explícitamente todos los datos requeridos por Siigo (tipo y número de identificación, nombre, al menos una responsabilidad fiscal, dirección completa con códigos DIAN de país/departamento/ciudad, y al menos un contacto con nombre) antes de llamar a esta tool. No la uses si falta información o si el usuario no ha confirmado los datos exactos del cliente a crear.",
      inputSchema: {
        person_type: z.enum(["Person", "Company"]).describe("Persona natural (Person) o jurídica (Company)."),
        id_type: z
          .string()
          .min(1)
          .describe('Código del tipo de documento en Siigo (ej. "13" cédula de ciudadanía, "31" NIT).'),
        identification: z
          .string()
          .min(1)
          .max(50)
          .describe("Número de identificación/NIT, sin caracteres especiales."),
        check_digit: z.string().optional().describe("Dígito de verificación del NIT, si aplica."),
        name: z
          .array(z.string().min(1))
          .min(1)
          .describe(
            "Nombre del cliente: para empresas, un solo elemento con la razón social; para personas, nombres y apellidos como elementos separados.",
          ),
        commercial_name: z.string().optional().describe("Nombre comercial, si es distinto al nombre principal."),
        type: z
          .enum(["Customer", "Supplier", "Other"])
          .optional()
          .describe('Tipo de tercero. Si se omite, Siigo asume "Customer".'),
        branch_office: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Número de sucursal. Si se omite, Siigo asume 0 (principal)."),
        active: z.boolean().optional().describe("Si se omite, Siigo crea el cliente como activo."),
        vat_responsible: z.boolean().optional().describe("Responsable de IVA. Si se omite, Siigo asume false."),
        fiscal_responsibilities: z
          .array(z.object({ code: z.string().min(1) }))
          .min(1)
          .describe('Responsabilidades fiscales DIAN, ej. [{ "code": "R-99-PN" }]. Requerido por Siigo.'),
        address: z
          .object({
            address: z.string().min(1).max(256).describe("Dirección física completa."),
            postal_code: z.string().optional(),
            city: z.object({
              country_code: z.string().min(1).describe('Código de país DIAN, ej. "Co".'),
              state_code: z.string().min(1).describe("Código de departamento DIAN."),
              city_code: z.string().min(1).describe("Código de ciudad DIAN."),
            }),
          })
          .describe("Dirección del cliente. Requerida por Siigo."),
        phones: z
          .array(
            z.object({
              indicative: z.string().optional(),
              number: z.string().optional(),
              extension: z.string().optional(),
            }),
          )
          .optional(),
        contacts: z
          .array(
            z.object({
              first_name: z.string().min(1),
              last_name: z.string().optional(),
              email: z.string().optional(),
            }),
          )
          .min(1)
          .describe("Al menos un contacto con nombre. Requerido por Siigo."),
        comments: z.string().optional(),
        related_users: z
          .object({ seller_id: z.number().int().optional(), collector_id: z.number().int().optional() })
          .optional()
          .describe("IDs de vendedor/cobrador asociados (consulta /v1/document-types y tu configuración de Siigo)."),
      },
    },
    async (input) => {
      try {
        const customer = await createCustomer(env, input);
        return {
          content: [
            { type: "text" as const, text: `✅ Cliente creado en Siigo.\n${formatCustomerSummaryLine(customer)}` },
          ],
          structuredContent: { customer },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
