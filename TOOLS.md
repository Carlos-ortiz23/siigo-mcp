# Herramientas del MCP de Siigo

28 tools en total: 1 de diagnóstico, 17 de lectura, 6 de escritura y 5 de analítica/inteligencia de negocio (que internamente solo hacen lecturas). Todas devuelven texto legible en `content` y, cuando aplica, datos crudos en `structuredContent` para que el cliente MCP los use programáticamente.

| Tool | Descripción | Lectura/Escritura |
|------|-------------|-------------------|
| `siigo_auth_test` | Prueba la autenticación del MCP contra Siigo sin exponer credenciales ni token. | Diagnóstico |
| `siigo_listar_clientes` | Lista clientes/terceros con paginación y filtros (identificación, sucursal, activo, tipo, persona, fechas). | Lectura |
| `siigo_buscar_cliente` | Busca un cliente por identificación exacta o por nombre aproximado (recorre páginas si Siigo no soporta el filtro). | Lectura |
| `siigo_obtener_cliente` | Detalle completo de un cliente por su ID (UUID). | Lectura |
| `siigo_crear_cliente` | Crea un cliente **real e irreversible** en Siigo. Requiere todos los campos obligatorios explícitos. | Escritura |
| `siigo_listar_productos` | Lista productos/servicios con paginación y filtros (código, grupo contable, tipo, inventario, activo, IDs). | Lectura |
| `siigo_buscar_producto` | Busca un producto por código exacto o por nombre/referencia/descripción aproximada. | Lectura |
| `siigo_obtener_producto` | Detalle completo de un producto (precios, impuestos, inventario por bodega). | Lectura |
| `siigo_crear_producto` | Crea un producto/servicio **real e irreversible** en el catálogo de Siigo. | Escritura |
| `siigo_listar_facturas` | Lista facturas de venta con paginación y filtros (documento, cliente, número, fechas). | Lectura |
| `siigo_obtener_factura` | Detalle completo de una factura (items, impuestos, pagos, total/saldo). | Lectura |
| `siigo_crear_factura` | Crea una factura de venta **real e irreversible**. Nunca envía a la DIAN ni por correo salvo que se pida explícitamente. | Escritura |
| `siigo_listar_compras` | Lista compras/facturas de proveedor. Filtros inferidos por analogía (Siigo no documenta públicamente el listado). | Lectura |
| `siigo_obtener_compra` | Detalle completo de una compra (items, pagos, proveedor, total/saldo). | Lectura |
| `siigo_listar_cotizaciones` | Lista cotizaciones con paginación y filtros (documento, cliente, fechas). | Lectura |
| `siigo_obtener_cotizacion` | Detalle completo de una cotización. | Lectura |
| `siigo_crear_cotizacion` | Crea una cotización **real** para un cliente existente. | Escritura |
| `siigo_listar_recibos_caja` | Lista recibos de caja. **No confirmado públicamente por Siigo** (ver nota abajo); puede fallar según la cuenta. | Lectura |
| `siigo_obtener_recibo_caja` | Detalle de un recibo de caja por ID. Misma advertencia de confiabilidad. | Lectura |
| `siigo_crear_recibo_caja` | Crea un recibo de caja **real e irreversible** (abono a factura o anticipo). | Escritura |
| `siigo_listar_comprobantes_contables` | Lista comprobantes contables (journal entries) con paginación y filtros de fecha. | Lectura |
| `siigo_obtener_comprobante_contable` | Detalle completo de un comprobante contable (cuentas, movimientos, terceros). | Lectura |
| `siigo_crear_comprobante_contable` | Crea un comprobante contable **real e irreversible**. Valida que débito = crédito antes de enviarlo a Siigo. | Escritura |
| `siigo_resumen_ventas` | Total vendido, N.º de facturas vigentes, promedio y clientes principales en un rango de fechas; compara dos períodos si se piden. | Lectura (analítica) |
| `siigo_resumen_compras` | Total comprado, N.º de compras, promedio y proveedores principales en un rango de fechas. | Lectura (analítica) |
| `siigo_resumen_cartera` | Cartera de clientes (suma del `balance` de facturas vigentes) y principales deudores. | Lectura (analítica) |
| `siigo_consultar_inventario` | Unidades disponibles por producto/bodega y alerta de stock bajo; puntual por código o recorriendo el catálogo. | Lectura (analítica) |
| `siigo_resumen_financiero` | Panorama ligero: ventas, compras, utilidad bruta estimada y cartera del período. No es un estado financiero formal. | Lectura (analítica) |

## Notas de confiabilidad de datos

- **Paginación de búsquedas** (`siigo_buscar_cliente`, `siigo_buscar_producto`): Siigo no documenta un filtro de nombre para clientes ni productos, así que estas tools recorren hasta 10 páginas del listado y filtran en memoria. Si el límite se alcanza, la respuesta lo indica explícitamente en vez de asumir que no hay más coincidencias.
- **Tools de analítica**: recorren hasta 50 páginas (`MAX_ANALYTICS_PAGES`, `src/utils/pagination.ts`) del endpoint correspondiente. Si el período tiene más datos que ese límite, la respuesta avisa que el cálculo puede estar incompleto en vez de reportar un total falso como definitivo.
- **`siigo_listar_compras` / `siigo_obtener_compra`**: la consulta por ID y la creación están confirmadas en la documentación oficial de Siigo; el listado (`GET /v1/purchases`) respondió 200 en pruebas reales contra la cuenta de BBLABS, pero sus filtros de query están inferidos por analogía con el resto de la API, no confirmados campo por campo en la documentación pública.
- **`siigo_listar_recibos_caja` / `siigo_obtener_recibo_caja`**: solo la creación (`POST /v1/vouchers`) está documentada y confirmada por Siigo. En pruebas reales contra la cuenta de BBLABS, el listado devolvió consistentemente `500 unhandled_error` — es decir, **no está soportado de forma confiable** por la API pública actual. Las tools existen para cuando Siigo lo habilite, pero hoy puede que solo `siigo_crear_recibo_caja` funcione para este recurso.
- **`siigo_resumen_financiero` / `siigo_resumen_cartera`**: no son estados financieros formales. No incluyen costo de ventas, gastos operativos, impuestos ni el plan de cuentas completo. Para eso, usa `siigo_listar_comprobantes_contables` directamente.

## Seguridad

Ninguna tool devuelve `access_key`, `username`, `access_token` ni headers de autenticación. Los errores de Siigo se traducen a `"Siigo rechazó la solicitud. Código: <status>. Detalle: <detalle>"` sin incluir secretos. Ver la sección de seguridad en `README.md`.
