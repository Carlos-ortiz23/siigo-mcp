import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getSiigoAccessToken } from "./siigo/auth";
import { registerAccountingTools } from "./tools/accounting";
import { registerAnalyticsTools } from "./tools/analytics";
import { registerCustomerTools } from "./tools/customers";
import { registerInvoiceTools } from "./tools/invoices";
import { registerProductTools } from "./tools/products";
import { registerPurchaseTools } from "./tools/purchases";
import { registerQuotationTools } from "./tools/quotations";
import { registerReceiptTools } from "./tools/receipts";
import { toToolErrorResult } from "./utils/errors";

export function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: "Siigo MCP",
    version: "1.0.0",
  });

  server.registerTool(
    "siigo_auth_test",
    {
      description:
        "Prueba la autenticación del MCP contra la API de Siigo Colombia sin exponer las credenciales ni el token.",
      inputSchema: {
        mensaje: z.string().optional(),
      },
    },
    async ({ mensaje }) => {
      try {
        await getSiigoAccessToken(env);

        return {
          content: [
            {
              type: "text" as const,
              text:
                "✅ Autenticación con Siigo exitosa. El MCP puede autenticarse correctamente." +
                (mensaje ? ` Mensaje: ${mensaje}` : ""),
            },
          ],
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );

  registerCustomerTools(server, env);
  registerProductTools(server, env);
  registerInvoiceTools(server, env);
  registerPurchaseTools(server, env);
  registerQuotationTools(server, env);
  registerReceiptTools(server, env);
  registerAccountingTools(server, env);
  registerAnalyticsTools(server, env);

  return server;
}
