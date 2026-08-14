import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { listInvoices } from "../siigo/invoices";
import { listProducts } from "../siigo/products";
import { listPurchases } from "../siigo/purchases";
import type { SiigoInvoice, SiigoProduct, SiigoPurchase } from "../siigo/types";
import { toToolErrorResult } from "../utils/errors";
import { collectAcrossPages, MAX_ANALYTICS_PAGES, MAX_PAGE_SIZE } from "../utils/pagination";

function formatMoney(value: number): string {
  return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(value);
}

function topEntries(totals: Map<string, number>, limit = 5): { identification: string; total: number }[] {
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([identification, total]) => ({ identification, total }));
}

interface SalesAggregate {
  totalVentas: number;
  numeroFacturas: number;
  facturasAnuladas: number;
  promedioPorFactura: number;
  clientesPrincipales: { identification: string; total: number }[];
  truncated: boolean;
  pagesFetched: number;
}

async function aggregateInvoices(env: Env, dateStart?: string, dateEnd?: string): Promise<SalesAggregate> {
  const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoInvoice>(
    (page) => listInvoices(env, { page, page_size: MAX_PAGE_SIZE, date_start: dateStart, date_end: dateEnd }),
    { maxPages: MAX_ANALYTICS_PAGES },
  );

  const vigentes = items.filter((invoice) => !invoice.annulled);
  const totalVentas = vigentes.reduce((sum, invoice) => sum + invoice.total, 0);

  const porCliente = new Map<string, number>();
  for (const invoice of vigentes) {
    const key = invoice.customer.identification;
    porCliente.set(key, (porCliente.get(key) ?? 0) + invoice.total);
  }

  return {
    totalVentas,
    numeroFacturas: vigentes.length,
    facturasAnuladas: items.length - vigentes.length,
    promedioPorFactura: vigentes.length > 0 ? totalVentas / vigentes.length : 0,
    clientesPrincipales: topEntries(porCliente),
    truncated,
    pagesFetched,
  };
}

interface PurchasesAggregate {
  totalCompras: number;
  numeroCompras: number;
  promedioPorCompra: number;
  proveedoresPrincipales: { identification: string; total: number }[];
  truncated: boolean;
  pagesFetched: number;
}

async function aggregatePurchases(env: Env, dateStart?: string, dateEnd?: string): Promise<PurchasesAggregate> {
  const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoPurchase>(
    (page) => listPurchases(env, { page, page_size: MAX_PAGE_SIZE, date_start: dateStart, date_end: dateEnd }),
    { maxPages: MAX_ANALYTICS_PAGES },
  );

  const totalCompras = items.reduce((sum, purchase) => sum + purchase.total, 0);

  const porProveedor = new Map<string, number>();
  for (const purchase of items) {
    const key = purchase.supplier.identification;
    porProveedor.set(key, (porProveedor.get(key) ?? 0) + purchase.total);
  }

  return {
    totalCompras,
    numeroCompras: items.length,
    promedioPorCompra: items.length > 0 ? totalCompras / items.length : 0,
    proveedoresPrincipales: topEntries(porProveedor),
    truncated,
    pagesFetched,
  };
}

interface CarteraAggregate {
  totalCartera: number;
  facturasConSaldo: number;
  deudoresPrincipales: { identification: string; total: number }[];
  truncated: boolean;
  pagesFetched: number;
}

async function aggregateCartera(env: Env, dateStart?: string, dateEnd?: string): Promise<CarteraAggregate> {
  const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoInvoice>(
    (page) => listInvoices(env, { page, page_size: MAX_PAGE_SIZE, date_start: dateStart, date_end: dateEnd }),
    { maxPages: MAX_ANALYTICS_PAGES },
  );

  const conSaldo = items.filter((invoice) => !invoice.annulled && (invoice.balance ?? 0) > 0);
  const totalCartera = conSaldo.reduce((sum, invoice) => sum + (invoice.balance ?? 0), 0);

  const porCliente = new Map<string, number>();
  for (const invoice of conSaldo) {
    const key = invoice.customer.identification;
    porCliente.set(key, (porCliente.get(key) ?? 0) + (invoice.balance ?? 0));
  }

  return {
    totalCartera,
    facturasConSaldo: conSaldo.length,
    deudoresPrincipales: topEntries(porCliente),
    truncated,
    pagesFetched,
  };
}

export function registerAnalyticsTools(server: McpServer, env: Env): void {
  server.registerTool(
    "siigo_resumen_ventas",
    {
      description:
        "Calcula un resumen de ventas de Siigo Colombia para un rango de fechas: total vendido, número de facturas vigentes (excluye anuladas), promedio por factura, y los 5 clientes principales por monto. Si además indicas un segundo rango de fechas, compara ambos períodos. Todo se calcula recorriendo facturas reales de Siigo (hasta un límite de páginas); si el límite se alcanza, la tool lo indica en vez de reportar un total incompleto como si fuera definitivo.",
      inputSchema: {
        fecha_inicio: z.string().min(1).describe("Fecha de inicio del período, yyyy-MM-dd."),
        fecha_fin: z.string().min(1).describe("Fecha de fin del período, yyyy-MM-dd."),
        fecha_inicio_comparacion: z
          .string()
          .optional()
          .describe("Fecha de inicio de un período de comparación, yyyy-MM-dd."),
        fecha_fin_comparacion: z
          .string()
          .optional()
          .describe("Fecha de fin de un período de comparación, yyyy-MM-dd."),
      },
    },
    async ({ fecha_inicio, fecha_fin, fecha_inicio_comparacion, fecha_fin_comparacion }) => {
      try {
        const actual = await aggregateInvoices(env, fecha_inicio, fecha_fin);
        const lines = [
          `Ventas del ${fecha_inicio} al ${fecha_fin}:`,
          `- Total vendido (facturas vigentes): ${formatMoney(actual.totalVentas)}`,
          `- Número de facturas vigentes: ${actual.numeroFacturas}`,
          `- Facturas anuladas excluidas del total: ${actual.facturasAnuladas}`,
          `- Promedio por factura: ${actual.numeroFacturas > 0 ? formatMoney(actual.promedioPorFactura) : "N/A (sin facturas vigentes)"}`,
        ];

        if (actual.clientesPrincipales.length > 0) {
          lines.push("- Clientes principales:");
          for (const cliente of actual.clientesPrincipales) {
            lines.push(`  · ${cliente.identification}: ${formatMoney(cliente.total)}`);
          }
        }

        if (actual.truncated) {
          lines.push(
            `Aviso: se alcanzó el límite de ${MAX_ANALYTICS_PAGES} páginas revisadas; el total puede estar incompleto para este período.`,
          );
        }

        let comparacion: (SalesAggregate & { fecha_inicio: string; fecha_fin: string; variacionPorcentual: number | null }) | null =
          null;

        if (fecha_inicio_comparacion && fecha_fin_comparacion) {
          const previo = await aggregateInvoices(env, fecha_inicio_comparacion, fecha_fin_comparacion);
          const variacionPorcentual =
            previo.totalVentas > 0 ? ((actual.totalVentas - previo.totalVentas) / previo.totalVentas) * 100 : null;

          comparacion = { ...previo, fecha_inicio: fecha_inicio_comparacion, fecha_fin: fecha_fin_comparacion, variacionPorcentual };

          lines.push("", `Comparación con ${fecha_inicio_comparacion} a ${fecha_fin_comparacion}:`);
          lines.push(`- Total vendido en ese período: ${formatMoney(previo.totalVentas)}`);
          lines.push(
            `- Variación: ${variacionPorcentual === null ? "no calculable (el período de comparación no tuvo ventas)" : `${variacionPorcentual.toFixed(1)}%`}`,
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
          structuredContent: { actual, comparacion },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_resumen_compras",
    {
      description:
        "Calcula un resumen de compras (facturas de proveedor) de Siigo Colombia para un rango de fechas: total comprado, número de compras, promedio por compra, y los 5 proveedores principales por monto. Se calcula recorriendo compras reales de Siigo (hasta un límite de páginas); si el límite se alcanza, la tool lo indica en vez de reportar un total incompleto como si fuera definitivo.",
      inputSchema: {
        fecha_inicio: z.string().min(1).describe("Fecha de inicio del período, yyyy-MM-dd."),
        fecha_fin: z.string().min(1).describe("Fecha de fin del período, yyyy-MM-dd."),
      },
    },
    async ({ fecha_inicio, fecha_fin }) => {
      try {
        const resumen = await aggregatePurchases(env, fecha_inicio, fecha_fin);
        const lines = [
          `Compras del ${fecha_inicio} al ${fecha_fin}:`,
          `- Total comprado: ${formatMoney(resumen.totalCompras)}`,
          `- Número de compras: ${resumen.numeroCompras}`,
          `- Promedio por compra: ${resumen.numeroCompras > 0 ? formatMoney(resumen.promedioPorCompra) : "N/A (sin compras)"}`,
        ];

        if (resumen.proveedoresPrincipales.length > 0) {
          lines.push("- Proveedores principales:");
          for (const proveedor of resumen.proveedoresPrincipales) {
            lines.push(`  · ${proveedor.identification}: ${formatMoney(proveedor.total)}`);
          }
        }

        if (resumen.truncated) {
          lines.push(
            `Aviso: se alcanzó el límite de ${MAX_ANALYTICS_PAGES} páginas revisadas; el total puede estar incompleto para este período.`,
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
          structuredContent: resumen,
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_resumen_cartera",
    {
      description:
        "Calcula la cartera de clientes (cuentas por cobrar) de Siigo Colombia: suma el campo 'balance' (saldo pendiente) de las facturas de venta no anuladas, e identifica los 5 clientes con mayor saldo pendiente. Si no indicas fechas, recorre todas las facturas disponibles hasta un límite de páginas (puede quedar incompleto para cuentas con mucho histórico; la tool lo indica si eso ocurre). No incluye cuentas por pagar a proveedores (usa 'siigo_resumen_compras' para eso) ni un análisis de antigüedad de cartera detallado.",
      inputSchema: {
        fecha_inicio: z.string().optional().describe("Fecha de inicio del período a considerar, yyyy-MM-dd."),
        fecha_fin: z.string().optional().describe("Fecha de fin del período a considerar, yyyy-MM-dd."),
      },
    },
    async ({ fecha_inicio, fecha_fin }) => {
      try {
        const resumen = await aggregateCartera(env, fecha_inicio, fecha_fin);
        const lines = [
          fecha_inicio && fecha_fin
            ? `Cartera de clientes (facturas del ${fecha_inicio} al ${fecha_fin}):`
            : "Cartera de clientes (todas las facturas disponibles):",
          `- Total pendiente de cobro: ${formatMoney(resumen.totalCartera)}`,
          `- Facturas con saldo pendiente: ${resumen.facturasConSaldo}`,
        ];

        if (resumen.deudoresPrincipales.length > 0) {
          lines.push("- Clientes con mayor saldo pendiente:");
          for (const deudor of resumen.deudoresPrincipales) {
            lines.push(`  · ${deudor.identification}: ${formatMoney(deudor.total)}`);
          }
        }

        if (resumen.truncated) {
          lines.push(
            `Aviso: se alcanzó el límite de ${MAX_ANALYTICS_PAGES} páginas revisadas; la cartera mostrada puede estar incompleta.`,
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
          structuredContent: resumen,
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_consultar_inventario",
    {
      description:
        "Consulta el inventario de productos con control de stock en Siigo Colombia: unidades disponibles totales, desglose por bodega cuando Siigo lo reporta, y alerta de productos con stock bajo. Si indicas 'codigo', consulta puntualmente ese producto; si no, recorre el catálogo de productos activos con control de inventario hasta un límite de páginas.",
      inputSchema: {
        codigo: z.string().optional().describe("Código exacto de un producto puntual a consultar."),
        umbral_stock_bajo: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Unidades disponibles iguales o por debajo de este umbral se marcan como stock bajo. Por defecto 5."),
      },
    },
    async ({ codigo, umbral_stock_bajo }) => {
      try {
        const umbral = umbral_stock_bajo ?? 5;

        if (codigo) {
          const response = await listProducts(env, { code: codigo, stock_control: true });
          const product = response.results[0];

          if (!product) {
            return {
              content: [
                {
                  type: "text" as const,
                  text: `No se encontró un producto con control de inventario y código "${codigo}".`,
                },
              ],
            };
          }

          const bajoStock = (product.available_quantity ?? 0) <= umbral;
          const lines = [
            `${product.name} (${product.code}): ${product.available_quantity ?? 0} unidades disponibles${bajoStock ? " ⚠️ stock bajo" : ""}.`,
          ];

          if (product.warehouses && product.warehouses.length > 0) {
            lines.push("Por bodega:");
            for (const warehouse of product.warehouses) {
              lines.push(`  · ${warehouse.name ?? warehouse.id}: ${warehouse.quantity}`);
            }
          }

          return {
            content: [{ type: "text" as const, text: lines.join("\n") }],
            structuredContent: { product },
          };
        }

        const { items, truncated, pagesFetched } = await collectAcrossPages<SiigoProduct>(
          (page) => listProducts(env, { page, page_size: MAX_PAGE_SIZE, stock_control: true, active: true }),
          { maxPages: MAX_ANALYTICS_PAGES },
        );

        const totalUnidades = items.reduce((sum, product) => sum + (product.available_quantity ?? 0), 0);
        const productosStockBajo = items
          .filter((product) => (product.available_quantity ?? 0) <= umbral)
          .sort((a, b) => (a.available_quantity ?? 0) - (b.available_quantity ?? 0));

        const lines = [
          `Inventario de ${items.length} producto(s) con control de stock (revisando ${pagesFetched} página(s)):`,
          `- Unidades disponibles totales: ${totalUnidades}`,
          `- Productos con stock bajo (≤ ${umbral} unidades): ${productosStockBajo.length}`,
        ];

        for (const product of productosStockBajo.slice(0, 10)) {
          lines.push(`  · ${product.name} (${product.code}): ${product.available_quantity ?? 0} unidades`);
        }

        if (truncated) {
          lines.push(
            `Aviso: se alcanzó el límite de ${MAX_ANALYTICS_PAGES} páginas revisadas; el inventario mostrado puede estar incompleto.`,
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
          structuredContent: {
            totalProductos: items.length,
            totalUnidades,
            productosStockBajo: productosStockBajo.length,
            detalleStockBajo: productosStockBajo.slice(0, 10),
            truncated,
          },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  server.registerTool(
    "siigo_resumen_financiero",
    {
      description:
        "Genera un panorama financiero ligero para un rango de fechas combinando ventas, compras y cartera de clientes de Siigo Colombia. IMPORTANTE: esto NO es un estado financiero formal (no incluye costo de ventas, gastos operativos, impuestos ni el plan de cuentas completo); para un análisis contable completo usa 'siigo_listar_comprobantes_contables'. Aquí solo se reporta: total ventas, total compras, una utilidad bruta estimada (ventas menos compras, sin ajustar por costos ni gastos) y la cartera de clientes pendiente de cobro en el período.",
      inputSchema: {
        fecha_inicio: z.string().min(1).describe("Fecha de inicio del período, yyyy-MM-dd."),
        fecha_fin: z.string().min(1).describe("Fecha de fin del período, yyyy-MM-dd."),
      },
    },
    async ({ fecha_inicio, fecha_fin }) => {
      try {
        const [ventas, compras, cartera] = await Promise.all([
          aggregateInvoices(env, fecha_inicio, fecha_fin),
          aggregatePurchases(env, fecha_inicio, fecha_fin),
          aggregateCartera(env, fecha_inicio, fecha_fin),
        ]);

        const utilidadEstimada = ventas.totalVentas - compras.totalCompras;

        const lines = [
          `Panorama financiero del ${fecha_inicio} al ${fecha_fin} (estimado, no es un estado financiero formal):`,
          `- Total ventas: ${formatMoney(ventas.totalVentas)} (${ventas.numeroFacturas} facturas vigentes)`,
          `- Total compras: ${formatMoney(compras.totalCompras)} (${compras.numeroCompras} compras)`,
          `- Utilidad bruta estimada (ventas - compras, sin costos/gastos/impuestos): ${formatMoney(utilidadEstimada)}`,
          `- Cartera pendiente de cobro (facturas del período): ${formatMoney(cartera.totalCartera)} (${cartera.facturasConSaldo} facturas con saldo)`,
        ];

        if (ventas.truncated || compras.truncated || cartera.truncated) {
          lines.push(
            "Aviso: uno o más cálculos alcanzaron el límite de páginas revisadas; las cifras pueden estar incompletas.",
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
          structuredContent: { ventas, compras, cartera, utilidadEstimada },
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
