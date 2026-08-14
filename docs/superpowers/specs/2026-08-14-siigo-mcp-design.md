# Diseño: MCP remoto de Siigo Colombia

Estado: aprobado implícitamente por el usuario (spec exhaustiva entregada de antemano, con instrucción explícita de no iterar preguntas y tomar las decisiones técnicas necesarias). Este documento condensa esa spec y fija las decisiones que la spec dejaba abiertas.

## 1. Contexto

Proyecto `siigo-mcp` (Cloudflare Worker + Wrangler 4 + TypeScript + `agents` SDK v2 + `@modelcontextprotocol/server` v2). El scaffold inicial (`create-cloudflare`) trae boilerplate de `chanfana`/`hono` (`src/endpoints/*`, `src/types.ts` con `Task`) que no tiene relación con el MCP real, que vive únicamente en `src/index.ts` usando `McpServer` + `createMcpHandler`. La autenticación contra Siigo (`POST /auth` con `username`, `access_key`, header `Partner-Id`) ya fue probada con éxito y NO se modifica.

## 2. Decisión: limpieza de scaffold

Se elimina `src/endpoints/`, el `Task` de `src/types.ts` y las dependencias `chanfana`/`hono` de `package.json` por ser código muerto no relacionado con el MCP. `AGENTS.md`/reglas de Cloudflare se conservan.

## 3. Arquitectura de módulos

```
src/
├── index.ts            # Worker entrypoint: solo wiring (createMcpHandler)
├── server.ts            # construye McpServer y registra todos los grupos de tools
├── siigo/
│   ├── auth.ts          # obtención + cache en memoria del access_token, renovación automática
│   ├── client.ts        # cliente HTTP centralizado (get/post/put), query building, errores
│   ├── types.ts         # tipos de dominio Siigo (Customer, Product, Invoice, etc.)
│   ├── customers.ts     # list/get/create de clientes
│   ├── products.ts
│   ├── invoices.ts
│   ├── purchases.ts
│   ├── quotations.ts     # solo si la API pública lo soporta (a confirmar con docs oficiales)
│   ├── receipts.ts        # recibos de caja
│   └── accounting.ts      # comprobantes contables
├── tools/
│   ├── customers.ts     # registro de tools MCP (zod inputSchema + descripciones)
│   ├── products.ts
│   ├── invoices.ts
│   ├── purchases.ts
│   ├── quotations.ts
│   ├── receipts.ts
│   ├── accounting.ts
│   └── analytics.ts      # tools de inteligencia de negocio (resumen_ventas, etc.)
└── utils/
    ├── pagination.ts     # schema zod de paginación + helper de recorrido multi-página
    └── errors.ts         # SiigoApiError + formateo seguro de errores para el LLM
```

Cada `siigo/*.ts` no sabe nada de MCP (son funciones puras contra la API). Cada `tools/*.ts` solo traduce input MCP → llamada a `siigo/*.ts` → texto/estructura de salida. `server.ts` importa los `register*Tools(server)` de cada archivo de `tools/`.

## 4. Autenticación y cache de token

Se mantiene el flujo ya probado (`auth.ts`). Se añade cache en memoria a nivel de módulo (variable global del isolate): `{ token, expiresAt }`. Antes de cada llamada, si `Date.now() < expiresAt - margen`, se reutiliza; si no, se re-autentica. Esto es una optimización de "warm isolate" (no hay garantía de persistencia entre cold starts) — decisión explícita para no introducir KV/Durable Objects que el usuario no pidió. El token nunca se loguea ni se devuelve en ninguna tool.

## 5. Cliente HTTP centralizado

`client.ts` expone `siigoRequest(env, {method, path, query, body})` que:
- obtiene el token vía `auth.ts`,
- arma headers (`Authorization: Bearer <token>`, `Partner-Id`, `Content-Type: application/json`),
- serializa query params (omitiendo `undefined`),
- parsea JSON de respuesta,
- si `!response.ok`, lanza `SiigoApiError` con `status`, `code`, `detail` (parseado del formato `{Errors:[{Code,Message}]}` de Siigo cuando exista), sin nunca incluir headers ni el access_key/token en el mensaje.

Los módulos `siigo/*.ts` usan este cliente para no repetir lógica HTTP.

## 6. Paginación

`utils/pagination.ts` define el shape zod común `{ page?: number, page_size?: number }` (valores por defecto razonables, tope máximo para evitar abuso) y un helper para recorrer varias páginas cuando una tool de alto nivel (búsqueda o analítica) lo necesite, con un límite duro de páginas para evitar loops largos en Workers (con free tier de CPU limitado). Los nombres exactos de los parámetros de query y de los campos de paginación de la respuesta se confirman contra la documentación oficial de Siigo (investigación en curso) antes de codificar `client.ts`/`siigo/*.ts`.

## 7. Búsqueda de clientes/productos por nombre

Si la API de Siigo expone filtro directo por nombre, se usa. Si no lo expone (a confirmar), `siigo_buscar_cliente`/`siigo_buscar_producto` recorren páginas del listado filtrando en memoria hasta un tope documentado (p. ej. 10 páginas), e informan explícitamente si el resultado pudo ser incompleto por ese tope. Nunca se inventan coincidencias.

## 8. Tools de escritura

Cada tool de escritura (`siigo_crear_*`) define su `inputSchema` con **todos los campos obligatorios de Siigo marcados como requeridos** (sin defaults inventados) y una `description` que indica explícitamente que la operación crea un documento real e irreversible en Siigo. No se implementa un flujo de confirmación adicional vía elicitation (el soporte de elicitation en clientes como ChatGPT es inconsistente); la salvaguarda es que el modelo debe reunir y pasar explícitamente todos los parámetros requeridos — si falta alguno, Zod rechaza la llamada antes de tocar Siigo.

## 9. Tools de inteligencia de negocio

`tools/analytics.ts` calcula únicamente a partir de datos reales obtenidos de los endpoints de lectura (facturas, compras, cartera/estado de cuenta si existe endpoint, inventario, etc.), paginando internamente dentro del límite de `utils/pagination.ts`. Si un indicador pedido en la spec (p. ej. "cartera" o "comparación por períodos") no puede derivarse de los endpoints públicos disponibles, la tool responde indicándolo explícitamente en vez de inventar un número.

## 10. Errores

`utils/errors.ts` define `SiigoApiError` y `toToolErrorResult(error)` que produce el texto `"Siigo rechazó la solicitud. Código: <status>. Detalle: <detail>"` (o mensaje genérico de red si no hubo respuesta), nunca incluyendo secretos.

## 11. Testing

Se agrega `vitest` como devDependency (no había test runner configurado). Tests unitarios en Node (sin necesidad de `@cloudflare/vitest-pool-workers`, ya que la lógica de negocio no depende de bindings de Workers más allá de `fetch` y el objeto `env`, que se puede pasar como objeto plano en los tests) para: `siigo/auth.ts` (cache/renovación), `siigo/client.ts` (mock de `fetch` global, manejo de errores), paginación, y un par de `tools/*.ts` representativos (clientes, productos) con `siigo/*.ts` mockeado. No se hacen pruebas contra producción en el suite automatizado.

## 12. MCP

Se mantiene `/mcp` vía `createMcpHandler` (default), sin lógica específica de Claude o ChatGPT — es un servidor MCP estándar sobre Streamable HTTP.

## 13. Pendiente de confirmación documental

Antes de codificar `siigo/purchases.ts`, `siigo/quotations.ts`, `siigo/receipts.ts` y `siigo/accounting.ts`, se confirma contra la documentación oficial de Siigo si esos recursos existen públicamente y con qué shape exacto. Si algún recurso de la spec del usuario no existe en la API pública, se implementan las demás tools igual y se reporta la ausencia al final, sin inventar el endpoint.
