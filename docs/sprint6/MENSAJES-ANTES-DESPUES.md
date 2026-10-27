# VALIA · Sprint 6 · Mensajes y estados: antes / después

**Responsable:** Elbis Vallejos. Regla aplicada: el empleador recibe un mensaje claro y accionable; nunca detalles internos (trazas, SQL, rutas, tablas, códigos HTTP, JSON).

## 1. Comparación

| # | Situación | Antes (Sprint 5) | Después (Sprint 6) | Evidencia |
|---|-----------|------------------|--------------------|-----------|
| 1 | Planilla con anomalía CSS y 0 errores | "Planilla sin errores (Lista para descargar)" + botón Descargar | Estado *Pendiente de corrección*, chip *1 anomalía CSS*, detalle por fila, sin botón de descarga | `01` → `03` |
| 2 | Descargar con problemas pendientes | Página con JSON crudo `{"exitoso":false,...}` | No se ofrece la descarga; si el backend la rechaza, aviso dentro de la página | `02` → `03` |
| 3 | Descargar con archivo alterado | Página con JSON crudo (409) | Aviso "No se puede descargar…", tarjeta roja y acciones bloqueadas | `09`,`10` → `11` |
| 4 | Error 500 al guardar una celda | `alert("No se pudo guardar: Error: <mensaje de la excepción>")` | Aviso en la página: "Ocurrió un problema inesperado. Tus datos no se modificaron…" (y el backend ya no envía el detalle) | Prueba FE-S6-07 |
| 5 | Error al eliminar | `alert("Error al eliminar: …")` | Aviso en la página con texto seguro | — |
| 6 | Carga con solo anomalías | "La planilla tiene 0 errores. Redirigiendo…" | "Planilla recibida. Encontramos 1 anomalía de cálculo CSS. Te llevamos al panel de revisión…" | — |
| 7 | Carga rechazada por el servidor | "El servidor rechazó la carga (HTTP 500)." | Mensaje según el caso, sin código HTTP | Pruebas FE-S6-07/11 |
| 8 | Sesión expirada / sin permiso | Texto del servidor | Texto propio: "Tu sesión expiró…" / "Tu usuario no tiene permiso…" | Prueba FE-S6-10 |
| 9 | Planilla completada | "Planilla completada (Solo lectura)" sin explicar cómo seguir | "Completada · solo lectura" + "Descargar de nuevo" + aviso de descarga | `07` |
| 10 | Historial | "0 errores" aunque hubiera anomalías | "2 errores · 1 anomalía CSS" o "Sin errores ni anomalías" | `12` |

## 2. Cómo funciona (`public/mensajes.js`)

- **5xx** → siempre un mensaje genérico. El texto del servidor se ignora.
- **401 / 403** → siempre texto propio (no se revela el motivo).
- **Otros 4xx** → se usa el mensaje del backend **solo si parece seguro**. Se descarta si contiene: trazas (`at fn (archivo.js:10)`), nombres de archivo de código, rutas (`/app/...`, `C:\...`), SQL, errores de PostgreSQL (`relation`, `violates`, `duplicate key`…), `valia.<tabla>`, códigos de sistema (`ECONNREFUSED`…), nombres de excepciones, `undefined/null`, o textos de más de 240 caracteres.
- **Red / timeout** → mensajes de conexión. En timeout se avisa revisar el historial antes de reenviar (evita cargas duplicadas).
- Los avisos se pintan con `textContent`: aunque el servidor enviara HTML, no se interpreta.

Pruebas automatizadas: `src/tests/frontendS6.test.ts` (FE-S6-07 a FE-S6-12).
