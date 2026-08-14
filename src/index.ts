import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

export default {
  fetch(request, env, ctx) {
    return createMcpHandler(() => createServer(env))(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
