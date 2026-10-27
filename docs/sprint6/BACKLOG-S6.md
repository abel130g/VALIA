# VALIA · Sprint 6 · Backlog priorizado y registro de defectos

**Mantiene:** Elbis Vallejos (PO). Prioridad según impacto en el Review #2 y en la pregunta del caso CSS.

## 1. Backlog del Sprint

| Prioridad | Ítem | Responsable | Estado |
|:---------:|------|-------------|--------|
| 1 | PB-08 · Persistencia de eventos + endpoint `GET /api/planillas/:id/eventos` | Miriam | Hecho (commit `7f8bfa0`) |
| 1 | PB-08 · Tarjeta "Actividad de la planilla" en la revisión | Elbis | Hecho |
| 1 | Estados y anomalías CSS visibles (CA-S6-01/02) | Elbis | Hecho |
| 1 | Mensajes de error seguros en carga, revisión e historial (CA-S6-05) | Elbis | Hecho |
| 1 | Corregir D-06 y D-07 (pruebas de regresión) antes del merge | Miriam | **Pendiente** |
| 2 | Repetir IDOR / acceso cruzado sobre `/eventos` y payloads | Wanytchy | Pendiente |
| 2 | PostgreSQL en CI + script de seguridad en pipeline | Diego | Pendiente |
| 2 | Guion de demo y dataset controlado | Elbis | Hecho (`GUION-DEMO-EMPLEADOR.md`) |
| 3 | Limpiar D-08 … D-11 (bitácora y archivos) | Miriam | Pendiente |
| 3 | LOC/ELOC final y métricas | Diego | Pendiente |
| — | Editar cuotas declaradas en la revisión | — | Fuera del MVP (se corrige recargando el archivo) |

## 2. Defectos detectados durante Sprint 6 (frontend / PO)

Encontrados al probar el flujo completo contra PostgreSQL local (base creada desde cero con `database/001`–`006` y los permisos del README).

| ID | Severidad | Defecto | Dónde | Estado |
|----|:---------:|---------|-------|--------|
| D-01 | **Alta** | Una planilla con **solo anomalías CSS** (0 errores de datos) quedaba `COMPLETADA` en la base: la pantalla la mostraba en solo lectura y la descarga respondía 400. El usuario quedaba sin salida. El endpoint ya trataba las anomalías como problema, pero la persistencia inicial no. | `src/repositories/persistenciaplanilla.ts` | **Corregido** (1 línea, revisar con Miriam) |
| D-02 | **Alta** | `PATCH /empleados/:indice` devolvía `"Error: " + error.message` en un 500 (mensaje temporal de depuración) → expone detalles internos. | `src/server.ts` | **Corregido** |
| D-03 | Media | "Descargar" navegaba directo a la URL: si el backend respondía 400/409 el usuario veía un JSON crudo. | `revision.js`, `dashboard.js` | **Corregido** (descarga con `fetch` + aviso) |
| D-04 | Media | Con anomalías y 0 errores, la revisión decía "Planilla sin errores (Lista para descargar)". | `revision.js` | **Corregido** |
| D-05 | Baja | Al cargar, el aviso decía "La planilla tiene 0 errores" cuando solo había anomalías. | `app.js` | **Corregido** |
| D-06 | **Alta (QA)** | `src/tests/normalizador.test.ts` fue reemplazado por una copia de la prueba de trazabilidad: se perdieron las 4 pruebas del normalizador (`validarEmpleado`, `contarResultados`). La regresión cuenta una prueba duplicada en vez de las originales. | tests | Abierto · Miriam |
| D-07 | Media (QA) | `trazabilidad.test.ts` hace `DELETE FROM valia.eventos_planilla`, pero el README revoca `DELETE` a `valia_app` → falla con *permission denied* en una base nueva. Además, los "triggers de inmutabilidad" y la "corrección de permisos" del commit no están en `database/` (no son reproducibles). | tests, `database/` | Abierto · Miriam |
| D-08 | Baja | `PLANILLA_CARGADA` se registra dos veces por carga (repositorio + endpoint). El frontend las agrupa, pero conviene dejar una. | `server.ts` / `planillaRepository.ts` | Abierto · Miriam |
| D-09 | Baja | `CAMBIO_ESTADO` de `sincronizarEstado` se guarda sin `organizacion_id`, así que no sale en la consulta por organización; y la consulta no trae los nombres de estado. El frontend oculta este tipo por ahora. | `planillaRepository.ts`, `eventoRepository.ts` | Abierto · Miriam |
| D-10 | Media (privacidad) | `CAMPO_CORREGIDO` guarda `nuevoValor` en la bitácora inmutable (puede ser cédula o NSS). La interfaz no lo muestra, pero queda almacenado sin poder borrarse. Decidir con Seguridad si se guarda. | `server.ts` | Abierto · Miriam + Wanytchy |
| D-11 | Baja | Al reemplazar una planilla se intenta borrar `storage/originales/<id>.bin`, pero los originales se guardan **sin** extensión → quedan archivos huérfanos. | `server.ts` | Abierto · Miriam |

**Resumen para el Review:** detectados 11 · corregidos 5 · abiertos 6.
