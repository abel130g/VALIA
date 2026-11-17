# VALIA · Contrato de API que usa el frontend (Sprint 7)

> Estado: **adaptado al backend real** fusionado desde `main` (PB-11, PB-12, PB-19).
> Fecha: 2026-11-17 · Fuente de verdad: `src/server.ts`, `src/routes/auditoria.ts`, `src/repositories/auditoriaRepository.ts`, `src/repositories/eventoRepository.ts`, `src/service/calculosCSS.ts`, `src/service/planillaService.ts`.

La primera versión de este documento (2026-11-16) era una propuesta del frontend escrita contra un servidor simulado. Este documento describe lo que el frontend consume **hoy** del backend real, qué cambió respecto a aquella propuesta y qué sigue faltando del lado de Backend. El frontend no modifica `src/`: lo que falta se deja degradar con elegancia y se anota en la sección 6.

Regla común: si un campo opcional no llega, la interfaz no muestra esa pieza y el resto sigue funcionando.

---

## 1. Rutas por rol

`GET /api/auth/me` devuelve `usuario.roles`. `public/auth.js` expone `ValiaAuth.listo` (promesa con el usuario) y las páginas **esperan el rol antes de pedir datos**, para que cada rol use solo sus rutas:

| Rol | Rutas que usa el frontend | Rutas que nunca llama |
|---|---|---|
| Empresa (`ELABORADOR_EMPRESA`, `ADMIN_EMPRESA`) | `/api/planillas*` | `/api/auditoria/*` (403) |
| Auditor (`AUDITOR_CSS`) | `/api/auditoria/*` (solo `GET`) | `/api/planillas*` (403) |

`bitacora.html` redirige al historial a quien no es auditor y no llega a pedir eventos; `index.html` (carga) redirige al auditor.

---

## 2. PB-11 · Auditor

### 2.1 Historial transversal — `public/dashboard.js`

`GET /api/auditoria/organizaciones`

```json
{ "exitoso": true, "organizaciones": [
  { "id": "7f17dca6-…", "tipo": "EMPRESA", "razonSocial": "Tecnología Istmeña, S.A.", "ruc": "155699999-2-2026", "estado": "ACTIVA", "totalPlanillas": 3 }
] }
```

`GET /api/auditoria/planillas` (sin parámetros: lista completa)

```json
{ "exitoso": true, "total": 1, "planillas": [
  { "id": "…", "organizacionId": "…", "organizacion": "Tecnología Istmeña, S.A.", "ruc": "155699999-2-2026",
    "periodo": "2026-10", "nombreArchivo": "planilla_octubre.csv", "formato": "csv",
    "fechaCarga": "2026-11-16T14:36:28.434Z", "estado": "completada",
    "totalEmpleados": 6, "totalErrores": 0, "totalAnomalias": 0,
    "integridad": { "estado": "VERIFICADA", "verificadaEn": "…" } }
] }
```

- El selector de organización se llena con `/organizaciones` (incluye las que no tienen planillas, con su cantidad) y filtra por `organizacionId`.
- Integridad: "Integridad verificada", "Alteración detectada" y **"Sin verificar"** (`integridad: null`; equivale al filtro `SIN_VERIFICAR` del backend). En la lista se muestra un indicador neutro "Sin verificar".
- Los filtros (estado, organización, integridad, fechas, búsqueda) se aplican **en el navegador** sobre la lista completa, para que las cifras por estado y el "N de M planillas" sigan siendo exactos. El backend acepta los mismos filtros como parámetros (`organizacionId`, `estado`, `integridad`, `desde`, `hasta`); se usarán si el volumen lo exige.
- El listado no trae `subidoPor` ni `nombreEmpresa`: la fila del auditor muestra organización · RUC · período · empleados y el formato.
- Sin acciones de descarga ni de eliminación: solo "Consultar".

### 2.2 Detalle de solo lectura — `public/revision.js` (modo auditor)

`GET /api/auditoria/planillas/:id` (detalle **sin empleados**; reverifica la integridad con actor SISTEMA)

```json
{ "exitoso": true, "planilla": {
  "id": "…", "organizacionId": "…", "organizacion": "…", "ruc": "…", "periodo": "2026-11",
  "nombreArchivo": "planilla_noviembre.csv", "formato": "csv", "tamanoBytes": 77,
  "fechaCarga": "…", "fechaActualizacion": "…", "estado": "pendiente", "subidoPor": "Carlos Martínez",
  "totalEmpleados": 6, "registrosValidos": 5, "registrosConError": 1, "totalErrores": 1, "totalAnomalias": 0,
  "errores": [ { "fila": 3, "campo": "numeroSeguroSocial", "mensaje": "El NSS debe tener entre 8 y 10 dígitos numéricos." } ],
  "integridad": { "estado": "VERIFICADA", "verificadaEn": "…" } } }
```

Se reutiliza `revision.html`: para el auditor se ocultan la tabla de empleados, la navegación de errores, las anomalías y todas las acciones, y se muestran una ficha de datos (organización, RUC, período, archivo, formato, tamaño, fechas, quién la subió, estado, integridad, totales) y la tabla "Errores de procesamiento" (fila, campo con nombre legible, mensaje). La actividad sale de `GET /api/auditoria/planillas/:id/eventos` (ver §3).

### 2.3 Bitácora del sistema — `public/bitacora.js`

`GET /api/auditoria/eventos?organizacionId&tipoEvento&desde&hasta&limite`

- Organización, tipo de evento y fechas (`AAAA-MM-DD`, días de Panamá) se envían **al servidor**, así el límite se aplica sobre lo filtrado. La búsqueda de texto es local.
- `limite` se envía explícito (200, el valor por defecto del backend). Si llegan 200 eventos, la página avisa que puede haber más y sugiere acotar.
- Un filtro inválido devuelve `400` con `mensaje`: se muestra "Revisa los filtros." con ese mensaje.
- Columnas: fecha, evento, planilla (nombre del archivo e ID), organización y actor (nombre y rol).
- Eventos de planillas borradas (`planilla_existe: false`): insignia "Eliminada" y **sin enlace** al detalle.
- El nombre del archivo solo viene en `metadata.nombreArchivo` de `PLANILLA_CARGADA`, `PLANILLA_REEMPLAZADA` y `PLANILLA_ELIMINADA`; para los demás eventos se completa con el de otro evento de la misma planilla cargado en la página. Si no hay ninguno se muestra "Planilla" con el ID.

### 2.4 Huella SHA-256

`armarIntegridad` (`src/service/integridadService.ts`) devuelve solo `{ estado, verificadaEn }`: **no hay `huella`** en ninguna respuesta. El bloque de huella con copiar de la revisión sigue preparado (`renderizarHuella`, acepta `huella` o `huellaSha256` de 64 hex) y hoy no se muestra. La línea de tiempo nunca pinta la huella ni los prefijos de 8 caracteres que llegan en `metadata` de `INTEGRIDAD_*` y `PLANILLA_ELIMINADA` (prueba `FE-S7-06`).

---

## 3. PB-12 · Eventos

### 3.1 Dos formas, un solo intérprete

Ambas rutas devuelven filas en **snake_case**:

| Campo | Empresa `GET /api/planillas/:id/eventos` | Auditor `/api/auditoria/…/eventos` |
|---|---|---|
| `id`, `tipo_evento`, `descripcion`, `fecha_evento`, `tipo_actor`, `metadata`, `usuario_nombres`, `usuario_apellidos` | Sí | Sí |
| `planilla_id`, `planilla_existe`, `organizacion_id`, `organizacion` | No | Sí |
| `rol_snapshot`, `estado_anterior`, `estado_nuevo`, `ip`, `user_agent` | No | Sí |

`GET /api/auditoria/planillas/:id/eventos` responde además `planillaExiste` en la raíz. Las dos formas se interpretan solo en `public/trazabilidad.js` (`ValiaTrazabilidad.normalizar`), que añade `planillaId`, `planillaExiste` (`true`/`false`/`null`), `organizacion`, `archivo` y `rol` (etiqueta legible de `rol_snapshot`, que puede traer varios roles separados por coma). También acepta camelCase por robustez. Nunca se muestran `ip`, `user_agent` ni valores corregidos (el backend ya quita `nuevoValor` en la ruta del auditor).

### 3.2 Tipos de evento

| `tipo_evento` | Texto en la interfaz |
|---|---|
| `PLANILLA_CARGADA`, `PLANILLA_REEMPLAZADA`, `CAMPO_CORREGIDO`, `PLANILLA_CORREGIDA`, `INTEGRIDAD_VERIFICADA`, `INTEGRIDAD_ALTERADA` | Sin cambios desde el Sprint 6 |
| `ARCHIVO_DESCARGADO` | "Excel SIPE descargado". Con `metadata.origen = "carga_inicial"` se indica que se generó en la misma carga; con `"descarga"`, que fue una descarga posterior. |
| `PLANILLA_ELIMINADA` | "Planilla eliminada". `metadata.motivo`: `"eliminacion"` o `"reemplazo"` (se explica cada caso). |
| `CAMBIO_ESTADO` | No se muestra (el estado actual ya está en la cabecera). |
| Otro | "Actividad registrada" (prueba `FE-S7-05`). |

`ARCHIVO_ORIGINAL_DESCARGADO` (propuesto por el frontend) **no existe** en el backend; se conserva en el catálogo sin efecto.

### 3.3 Eliminar planilla (empresa) — `public/dashboard.js`

`DELETE /api/planillas/:id`

- `409 { codigo: "PLANILLA_COMPLETADA", mensaje }`: no se puede borrar una planilla completada.
- `409 { codigo: "INTEGRIDAD_ALTERADA", mensaje }`: no se puede borrar una planilla con integridad alterada.
- El borrado se registra como `PLANILLA_ELIMINADA` en la misma transacción y la migración 009 conserva los eventos anteriores.

En la interfaz: el botón de eliminar **no se ofrece** en planillas completadas ni alteradas; si aun así llega un 409 (la planilla cambió mientras la lista estaba abierta) se muestra el `mensaje` del servidor y se recarga el historial. Se restauraron los textos que se habían suavizado: el diálogo dice que el borrado queda registrado en la bitácora, la bitácora dice que los eventos se conservan aunque la planilla se elimine, y el detalle de `PLANILLA_ELIMINADA` dice que la actividad anterior se conserva.

La franja del auditor **no** afirma que sus consultas quedan registradas: el backend lo dejó para S9.

---

## 4. PB-19 · Cuota patronal y problemas de la planilla

### 4.1 Verificación por trabajador — `public/revision.js`

No existe un campo `tasaPatronal` en la planilla (lo suponía la propuesta). Cada elemento de `verificacionCSS` trae:

```json
{ "fila": 2, "estado": "No verificable", "mensajes": [], "baseCotizable": 1450,
  "conceptos": [
    { "concepto": "seguroSocial",    "tasaPorcentaje": 9.75,  "declarado": null, "calculado": 141.38, "diferencia": null, "estado": "No verificable" },
    { "concepto": "seguroEducativo", "tasaPorcentaje": 1.25,  "declarado": null, "calculado": 18.13,  "diferencia": null, "estado": "No verificable" },
    { "concepto": "cuotaPatronal",   "tasaPorcentaje": null,  "declarado": null, "calculado": null,   "diferencia": null, "estado": "No verificable" }
  ] }
```

- `tasaPorcentaje` de `cuotaPatronal` es `13.25`, `14.25` o `15.25` según el período del documento (`TASAS_PATRONALES`), o `null` si el documento no trae período.
- El frontend resume el concepto `cuotaPatronal` de todos los trabajadores:
  - con tasa: chip "Cuota patronal 13,25 %" (período al pasar el cursor);
  - sin tasa: chip "Cuota patronal no verificable" y un aviso que explica por qué;
  - con tasa pero sin monto declarado: aviso de que no hay con qué comparar.
- Planillas anteriores a PB-19 no traen el concepto: no se muestra nada.
- Las anomalías siguen saliendo de `mensajes`, que para la cuota patronal ya incluyen "tasa vigente en AAAA-MM".

### 4.2 `problemasPlanilla` y `periodoDetectado`

- `POST /api/planillas` con `422` trae `problemasPlanilla: [{ campo, mensaje }]`; con descarga directa (`200`, Excel) solo llega la cantidad en la cabecera `X-Problemas-Planilla`. `public/app.js` muestra un aviso no bloqueante en el resultado de la carga en ambos casos.
- `GET /api/planillas/:id` trae `problemasPlanilla` (recalculado desde el período guardado) y, en planillas nuevas, `periodoDetectado`. La revisión muestra cada problema como aviso no bloqueante.

---

## 5. HU-11 · Exportar reporte

El backend no tiene endpoint de exportación. El auditor tiene en el historial el botón **"Exportar CSV"**, que genera el archivo en el navegador (`public/exportar.js`) con las planillas visibles tras los filtros:

- Columnas: Organización, RUC, Período, Archivo, Fecha de carga (`AAAA-MM-DD HH:MM`, hora local), Estado, Integridad, Empleados, Errores, Anomalías.
- UTF-8 con BOM, separador coma, CRLF, todos los campos entre comillas con comillas internas duplicadas.
- Celdas que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno se anteponen con `'` (inyección de fórmulas).
- Descarga con `Blob` y enlace temporal; nombre `VALIA_planillas_AAAA-MM-DD.csv`.

---

## 6. Pendiente de Backend (no bloquea al frontend)

| # | Tema | Estado en el frontend |
|---|---|---|
| 1 | **Huella SHA-256 para el auditor.** No se expone en ninguna respuesta. | Bloque preparado y oculto. A decidir con Seguridad si se muestra la original, la actual o ambas. |
| 2 | **Registro de las consultas del auditor** en la bitácora (dejado para S9). | La interfaz no afirma que se registren. |
| 3 | **Exportación en el servidor** (HU-11): firmada, con más columnas o con registro de quién exportó. | CSV generado en el navegador con lo que ya ve el auditor. |
| 4 | **Paginación de eventos.** Hay `limite` (máx. 1000) pero no desplazamiento ni cursor. | Se avisa al llegar a 200 y se sugiere acotar con filtros. |
| 5 | **Filtro por usuario** en la bitácora. | No se ofrece. |
| 6 | **Nombre del archivo en todos los eventos.** Solo viaja en `metadata` de carga, reemplazo y borrado. | Se completa con otros eventos de la misma planilla. |
| 7 | **Período en CSV/Excel.** Si el documento no lo trae, `periodo` se completa con el mes actual, `problemasPlanilla` queda vacío y la cuota patronal queda "No verificable" sin un problema que lo explique. | La revisión explica el motivo a partir de `tasaPorcentaje: null`. |
| 8 | **Detalle de una planilla borrada** para el auditor: `/api/auditoria/planillas/:id` responde 404 aunque sus eventos existan. | En la bitácora no se enlaza al detalle de planillas eliminadas. |
| 9 | **Página 404** en rutas inexistentes (ruta comodín en `src/server.ts`). | `public/404.html` existe; solo se ve en `/404.html`. |

---

## 7. Sin cambios respecto al Sprint 6

`PATCH /api/planillas/:id/empleados/:indice`, `POST /api/planillas/:id/marcar-corregida`, `GET /api/planillas/:id/descargar` y `/api/auth/*` se consumen igual. La carga (`POST /api/planillas`) se envía con `XMLHttpRequest` para mostrar el porcentaje real de subida; cuerpo, códigos y cabeceras son los mismos, más `X-Problemas-Planilla`.

---

## 8. Base para PB-18 (panel de supervisión, Sprint 9)

No hay endpoint propuesto todavía. El sistema visual ya tiene las piezas que usará el panel (franja de cifras, tabla densa, filtros, insignias de estado, exportación CSV). El contrato del panel se define en el Sprint 9 a partir de los datos que Backend pueda agregar por organización y período.

---

## 9. Cómo se probó

Contra el backend real (`http://localhost:3999`, PostgreSQL local con migraciones 001–009) con las cuentas de los seeds de empresa y de auditor. El servidor simulado (`VALIA-preview/mock-server.cjs`, fuera del repositorio) implementa la propuesta anterior y **ya no** refleja este contrato.
