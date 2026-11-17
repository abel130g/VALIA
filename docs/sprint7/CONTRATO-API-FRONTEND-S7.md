# VALIA · Contrato de API que espera el frontend (Sprint 7)

> Estado: **propuesta del frontend, pendiente de validar con Backend y Seguridad.**
> Fecha: 2026-11-16 · Historias: PB-11, PB-12, PB-19 (y base para PB-18, Sprint 9)

El frontend del Sprint 7 ya está escrito contra este contrato. Nada de lo que sigue existe todavía en `src/server.ts`: son los nombres y formas que el frontend asumió. Si Backend decide otros, se cambian en los archivos indicados en cada sección.

Regla común: **todo lo nuevo es opcional para el frontend.** Si un campo o endpoint no llega, la interfaz no muestra esa pieza y el resto sigue funcionando igual que en el Sprint 6.

---

## 1. PB-11 · Rol auditor (solo lectura)

### 1.1 Identificación del rol

`GET /api/auth/me` y `POST /api/auth/login` ya devuelven `usuario.roles`. El frontend activa el modo auditor cuando la lista incluye `AUDITOR_CSS`.

| Efecto en la interfaz | Archivo |
|---|---|
| Franja "Modo auditor · solo lectura", menú con "Planillas" y "Bitácora" | `public/auth.js` |
| Se ocultan cargar, editar, marcar corregida, descargar y eliminar | `public/css/layout.css` (`[data-solo-edicion]`), `public/revision.js`, `public/dashboard.js` |
| `index.html` redirige al historial; `bitacora.html` redirige a quien no es auditor | `public/auth.js` |

Esto es **solo presentación**. El backend debe rechazar con `403` cualquier `POST`, `PATCH` o `DELETE` de un auditor; el frontend ya muestra un aviso ante un `403`.

Decisión que necesita Backend: hoy `ROLES_PLANILLAS` protege todo `/api/planillas`. El auditor necesita `GET` sobre esas rutas y nada más.

### 1.2 Consulta transversal de planillas

`GET /api/planillas` — para el auditor devuelve las planillas de **todas** las organizaciones. Mismo formato de hoy, más un campo:

| Campo | Tipo | Uso |
|---|---|---|
| `organizacion` | texto | Nombre de la organización dueña. Se muestra en cada fila y entra en la búsqueda. |

`GET /api/planillas/:id` y `GET /api/planillas/:id/eventos` — mismas respuestas de hoy, sin filtrar por la organización de la sesión cuando el rol es auditor.

Nota (HU-11): en "Mis planillas" el auditor filtra en el navegador por organización, integridad y fecha de carga sobre lo que devuelve `GET /api/planillas` (`public/dashboard.js`). No requiere parámetros nuevos en el servidor.

### 1.3 Huella SHA-256

Dentro de `integridad`, en la lista y en el detalle, **solo para el auditor**:

```json
"integridad": {
  "estado": "VERIFICADA",
  "verificadaEn": "2026-11-16T09:57:00.000Z",
  "huella": "bb85fef89bca3e12…"
}
```

- `huella`: 64 caracteres hexadecimales. También se acepta el nombre `huellaSha256`.
- El frontend la muestra agrupada de 4 en 4 con botón de copiar, únicamente si el usuario es auditor y el valor tiene ese formato (`public/revision.js`, `renderizarHuella`).
- Para los demás roles el backend **no debe enviarla**. La línea de tiempo y el indicador de integridad nunca la pintan (prueba `FE-S7-06`).

A confirmar con Seguridad: si el auditor debe ver la huella original, la actual o ambas. Hoy el frontend muestra una sola.

### 1.4 Bitácora del sistema

`GET /api/auditoria/eventos` — solo auditor (`403` para el resto).

```json
{
  "exitoso": true,
  "eventos": [
    {
      "id": 1042,
      "tipo_evento": "PLANILLA_ELIMINADA",
      "fecha_evento": "2026-11-15T14:10:00.000Z",
      "tipo_actor": "USUARIO",
      "usuario_nombres": "Iveth",
      "usuario_apellidos": "Santamaría",
      "metadata": null,
      "planilla_id": "f0b9c8d7-6666-4a6b-9c1e-000000000006",
      "nombre_archivo": "planilla_prueba_duplicada.csv",
      "organizacion": "Agroexportadora Chiricana, S.A.",
      "planilla_eliminada": true
    }
  ]
}
```

| Campo | Obligatorio | Nota |
|---|---|---|
| `id`, `tipo_evento`, `fecha_evento`, `tipo_actor`, `usuario_nombres`, `usuario_apellidos`, `metadata` | Sí | Igual que en `/api/planillas/:id/eventos`. |
| `planilla_id`, `nombre_archivo`, `organizacion` | Recomendado | Deben conservarse aunque la planilla se borre (PB-12). |
| `planilla_eliminada` | Opcional | Si es `true`, el nombre no se enlaza a la revisión. |

- Si responde `404`, la página muestra "La bitácora aún no está disponible" en lugar de un error.
- **Pendiente:** el frontend filtra y busca en el navegador sobre lo recibido. No hay paginación ni filtros por fecha en el servidor; con volumen real hará falta acordar `?desde=&hasta=&tipo=&pagina=`.
- Archivo: `public/bitacora.js`.

---

## 2. PB-12 · Bitácora y eventos nuevos

Tipos de evento que el frontend ya traduce (`public/trazabilidad.js`, `CATALOGO`):

| `tipo_evento` | Texto en la interfaz | Estado |
|---|---|---|
| `PLANILLA_CARGADA`, `PLANILLA_REEMPLAZADA`, `CAMPO_CORREGIDO`, `PLANILLA_CORREGIDA`, `ARCHIVO_DESCARGADO`, `INTEGRIDAD_VERIFICADA`, `INTEGRIDAD_ALTERADA` | Sin cambios | Existen desde el Sprint 6 |
| `PLANILLA_ELIMINADA` | "Planilla eliminada" | **Nombre propuesto** |
| `ARCHIVO_ORIGINAL_DESCARGADO` | "Archivo original descargado" | **Nombre propuesto** |

Descarga de la carga inicial (planilla que llega sin errores y se descarga en la misma petición): el frontend la distingue si el evento `ARCHIVO_DESCARGADO` trae en `metadata` **cualquiera** de estas dos formas:

```json
{ "cargaInicial": true }
{ "origen": "CARGA_INICIAL" }
```

Un `tipo_evento` que el frontend no conozca se muestra como "Actividad registrada" y no rompe la vista (prueba `FE-S7-05`). Igual que antes, la interfaz nunca muestra valores corregidos.

Sobre el reemplazo atómico: no cambia nada en el frontend. El evento `PLANILLA_REEMPLAZADA` se sigue mostrando como "Nueva versión cargada".

Hasta que Backend aplique la migración 009 (hoy los eventos se borran en cascada con la planilla), la interfaz ya no afirma que los eventos se conservan al borrar una planilla (bitácora, diálogo de eliminar y detalle de `PLANILLA_ELIMINADA`).

---

## 3. PB-19 · Cuota patronal por período

`GET /api/planillas/:id` puede incluir la tasa que se aplicó al período de la planilla:

```json
"tasaPatronal": { "porcentaje": 13.25, "vigenteDesde": "2025-03" }
```

- También se acepta solo el número: `"tasaPatronal": 13.25`.
- Se muestra como chip "Cuota patronal 13.25 %" en la cabecera de la revisión; `vigenteDesde` aparece al pasar el cursor.
- Si el campo no llega, no se muestra el chip.
- El frontend **no calcula ni decide** la tasa: solo muestra la que confirma el backend.
- Archivo: `public/revision.js` (`tasaPatronal`).

---

## 4. Sin cambios respecto al Sprint 6

El resto de la API se consume igual: `POST /api/planillas`, `PATCH /api/planillas/:id/empleados/:indice`, `POST /api/planillas/:id/marcar-corregida`, `GET /api/planillas/:id/descargar`, `DELETE /api/planillas/:id` y `/api/auth/*`.

Una diferencia técnica: la carga (`POST /api/planillas`) ahora se envía con `XMLHttpRequest` en lugar de `fetch`, para mostrar el porcentaje real de subida. El cuerpo (`multipart/form-data`, campo `archivo`), los códigos y las cabeceras `Content-Disposition` y `X-Planilla-Id` que lee el frontend son los mismos.

El frontend no modifica `src/server.ts`. La página `public/404.html` existe, pero el servidor solo la entrega en `/404.html`; mostrarla en rutas inexistentes requiere un cambio de Backend (ruta comodín que responda `404` con ese archivo).

---

## 5. Base para PB-18 (panel de supervisión, Sprint 9)

No hay endpoint propuesto todavía. El sistema visual ya tiene las piezas que usará el panel (franja de cifras, tabla densa, filtros, insignias de estado). El contrato del panel se define en el Sprint 9 a partir de los datos que Backend pueda agregar por organización y período.

---

## 6. Cómo probarlo sin backend

El servidor de demostración (fuera del repositorio, `VALIA-preview/mock-server.cjs`) implementa este contrato con datos en memoria. Sirve para revisar la interfaz; **no** valida planillas ni reemplaza las pruebas contra el backend real.
