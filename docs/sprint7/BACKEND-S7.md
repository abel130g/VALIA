# VALIA · Sprint 7 · Backend

**Mantiene:** Adolfo López (Backend). Verificado contra el código de `main` el 2026-11-17.

Este documento resume qué cambió en Backend durante el Sprint 7, cómo aplicarlo y probarlo, qué decisiones quedan para que el equipo revise y cómo se reparte la lista «Pendiente de Backend» de Frontend. **No define rutas nuevas**: las rutas que consume el frontend están en `docs/sprint7/CONTRATO-API-FRONTEND-S7.md` (sección 6 incluida), y ese es el único contrato de API del sprint.

---

## 1. Qué cambió por PB

Las tres MR están fusionadas en `main`.

| PB | MR | Commit de merge | Qué entrega |
|----|----|-----------------|-------------|
| PB-12 · Bitácora íntegra | !15 | `b317aa9` | Migración `009`, borrado con conservación de eventos, reemplazo atómico, descargas registradas y un solo evento de carga |
| PB-11 · Consultas del auditor | !16 | `e169448` | `/api/auditoria`, solo `GET`, para el rol `AUDITOR_CSS` |
| PB-19 · Cuota patronal (apoyo) | !17 | `85ad520` | Cuota patronal y período extraídos del documento; tasa patronal con vigencia |

### PB-12 · Bitácora íntegra

- **Migración `database/009_bitacora_integra.sql`:** quita la clave foránea de `eventos_planilla` hacia `planillas` (los eventos sobreviven al borrado) y el trigger `trigger_proteger_eventos` rechaza `UPDATE` y `DELETE`, también si los intenta un administrador. Comprueba que `valia_app` conserve solo `SELECT` e `INSERT` sobre la bitácora.
- **Borrado (`DELETE /api/planillas/:id`):** responde `409` con `codigo: "PLANILLA_COMPLETADA"` si la planilla está completada y `409` con `codigo: "INTEGRIDAD_ALTERADA"` si su integridad está alterada. Si procede, borra la planilla y registra `PLANILLA_ELIMINADA` en la misma transacción.
- **Reemplazo atómico:** al cargar de nuevo el mismo archivo, la planilla nueva, los eventos `PLANILLA_REEMPLAZADA` / `PLANILLA_ELIMINADA` (motivo `reemplazo`) y el borrado de la anterior ocurren en una sola transacción. El original viejo se borra del disco solo después del `COMMIT`.
- **Descargas registradas:** `ARCHIVO_DESCARGADO` con `metadata.origen` igual a `carga_inicial` (Excel generado en la misma carga) o `descarga` (`GET /api/planillas/:id/descargar`).
- **Un solo evento de carga**, dentro de la transacción del guardado, y todo evento de usuario guarda `ip`, `user_agent` y `rol_snapshot`.
- **Archivos principales:** `database/009_bitacora_integra.sql`, `database/README.md`, `.gitlab-ci.yml`, `src/server.ts`, `src/repositories/planillaRepository.ts`, `src/repositories/persistenciaplanilla.ts`, `src/repositories/eventoRepository.ts`, `src/repositories/planillaAppRepository.ts`; pruebas en `src/tests/descargasEventos.test.ts`, `src/tests/reemplazoAtomico.test.ts` y `src/tests/trazabilidad.test.ts`.

### PB-11 · Consultas del auditor

- **Rutas** (solo `GET`, rol `AUDITOR_CSS`, ve todas las organizaciones): `/api/auditoria/organizaciones`, `/api/auditoria/planillas`, `/api/auditoria/planillas/:id`, `/api/auditoria/planillas/:id/eventos` y `/api/auditoria/eventos`. Parámetros, ejemplos y errores: `docs/sprint7/CONTRATO-API-FRONTEND-S7.md`, secciones 2 y 3.
- Cualquier otro método da `404`; el auditor recibe `403` en `/api/planillas` y la empresa `403` en `/api/auditoria`.
- Muestra también los eventos de planillas ya borradas (`planilla_existe: false`).
- **Archivos principales:** `src/routes/auditoria.ts`, `src/repositories/auditoriaRepository.ts`, `src/service/authService.ts` (`ROLES_AUDITORIA`), `src/server.ts`, `pruebas-seguridad/seed-auditor.sql`, `.gitlab-ci.yml`; pruebas en `src/tests/auditoria.test.ts`.

### Apoyo a PB-19 · Cuota patronal y período

- La cuota patronal declarada y el período se extraen del documento (PDF por Gemini; en CSV/Excel, de la columna correspondiente).
- `TASAS_PATRONALES` en `src/service/calculosCSS.ts`: 13,25 % hasta 2027-02, 14,25 % de 2027-03 a 2029-02 y 15,25 % desde 2029-03. `tasaPatronal(periodo)` devuelve `null` si no hay período válido, y entonces el concepto `cuotaPatronal` queda «No verificable».
- Un período faltante se reporta en `problemasPlanilla` (campo `periodo`); no bloquea la carga.
- **Archivos principales:** `src/service/calculosCSS.ts`, `src/service/planillaService.ts`, `src/service/geminiMapper.ts`, `src/service/normalizador.ts`, `src/server.ts`; pruebas en `src/tests/calculosCSS.test.ts` y `src/tests/planillaService.test.ts`.

---

## 2. Aplicar la `009` en una base local

La `009` se ejecuta con el **usuario administrador** de PostgreSQL (el mismo con el que se aplicaron `001`–`008`), **nunca con `valia_app`**: la migración aborta si `current_user` es `valia_app`. Se puede repetir sin error.

```bash
psql -X -v ON_ERROR_STOP=1 -h localhost -U <usuario_administrador> -d valia_db -f database/009_bitacora_integra.sql
```

Con PostgreSQL en Docker (README, «PostgreSQL con Docker»), sin `psql` instalado:

```bash
docker exec valia-pg rm -rf tmp/valia
docker cp database valia-pg:tmp/valia
docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/009_bitacora_integra.sql
```

- Orden de ejecución (el mismo del CI, `.gitlab-ci.yml`, bucle de migraciones): `001`, `002`, `003` (solo desarrollo), `006`, `007`, `008`, `009`.
- No vuelvas a ejecutar la `007` después de la `009`: restauraría el borrado en cascada de los eventos.
- Las migraciones `001`–`009` no se modifican; un cambio de esquema va en una `010` nueva y se añade al orden del CI. Detalle en `database/README.md`.

---

## 3. Datos de prueba

`pruebas-seguridad/seed-auditor.sql` crea una organización de tipo `CSS` y un usuario con rol `AUDITOR_CSS` para probar `/api/auditoria`. Es solo para desarrollo y pruebas; el correo y la contraseña están en el propio archivo. El CI lo carga después de `seed-segunda-organizacion.sql`. Se ejecuta como `valia_app` y se puede repetir sin duplicar datos. Seguridad y Calidad pueden sustituirlo por su propio usuario auditor de prueba.

---

## 4. Decisiones propuestas que el equipo debe revisar

| # | Decisión propuesta | Dónde se nota |
|---|--------------------|---------------|
| 1 | No se borran planillas `completada` ni con integridad `ALTERADA` (`409`). | `DELETE /api/planillas/:id` |
| 2 | Una anomalía en la cuota patronal cuenta como anomalía y **bloquea la descarga**, igual que las obreras. | `GET /api/planillas/:id/descargar` |
| 3 | Un PDF sin período se carga y se reporta (`problemasPlanilla`); no bloquea la descarga. Si la planilla queda completada, ya no se puede corregir. | `POST /api/planillas`, `GET /api/planillas/:id` |
| 4 | La tasa patronal es una constante con vigencia en `calculosCSS.ts`, no una tabla en la base (sin migración). Falta que Calidad valide las tasas y la base cotizable. | `TASAS_PATRONALES` |
| 5 | Las consultas del auditor aún no se registran en la bitácora. | `/api/auditoria/*` |

---

## 5. Cómo probarlo

Automáticas (con PostgreSQL local y la `009` aplicada):

```bash
npm test
npm run db:test
```

Con el servidor arriba (`npm run dev`, puerto 3000), la batería de seguridad del Sprint 6:

```bash
node pruebas-seguridad/pruebas-sprint6.mjs
```

Pasos manuales cortos, en `http://localhost:3000`:

| PB | Pasos | Resultado esperado |
|----|-------|--------------------|
| PB-12 | Cargar una planilla con errores y eliminarla; revisar su actividad | Se elimina y queda `PLANILLA_ELIMINADA` |
| PB-12 | Intentar eliminar una planilla `completada` | `409` con `PLANILLA_COMPLETADA` |
| PB-12 | Cargar dos veces `docs/sprint6/dataset-demo/planilla_octubre_demo.csv` | Una sola planilla; la actividad de ambas versiones muestra el par `PLANILLA_REEMPLAZADA` / `PLANILLA_ELIMINADA` |
| PB-12 | Cargar una planilla sin problemas y descargarla dos veces | Un solo evento de carga, un `ARCHIVO_DESCARGADO` con origen `carga_inicial` y uno con origen `descarga` |
| PB-11 | Cargar `pruebas-seguridad/seed-auditor.sql` e iniciar sesión como auditor | `GET /api/auditoria/planillas` lista planillas de todas las organizaciones |
| PB-11 | Con la sesión del auditor, `DELETE /api/planillas/<id>` | `403`; y `DELETE`/`POST` sobre `/api/auditoria/...` dan `404` |
| PB-19 | Cargar un PDF con período (por ejemplo marzo 2027) y otro sin período | Con período: tasa 14,25 % y anomalía si la cuota difiere; sin período: `X-Problemas-Planilla: 1` y cuota patronal «No verificable» |

---

## 6. Respuesta a «Pendiente de Backend» (propuesta)

Los 9 puntos son los de la sección 6 de `docs/sprint7/CONTRATO-API-FRONTEND-S7.md`. **Es una propuesta de Backend**; el reparto final lo decide el equipo con el Scrum Master. «S9 · PB-18» es el panel de supervisión de la CSS.

| # | Tema | ¿Resuelto? | Propuesta | Notas |
|---|------|:----------:|-----------|-------|
| 1 | Huella SHA-256 para el auditor | No | S9 · PB-18 | Antes decide Seguridad si se muestra la huella original, la actual o ambas. Hoy `armarIntegridad` devuelve solo `estado` y `verificadaEn`. |
| 2 | Registro de las consultas del auditor | No | S9 · PB-18 | Requiere esquema: `eventos_planilla.planilla_id` es `NOT NULL` y un listado no tiene planilla. Opciones: tabla nueva en la `010` o `planilla_id` nulable. Decidir si listado y detalle se registran por igual. |
| 3 | Exportación en el servidor (HU-11) | No | S9 · PB-18 | El PO decide formato y columnas (CSV/Excel, firmada o no, quién exportó). Incluye exportar los errores de una o varias planillas, y si el auditor ve el valor del campo. |
| 4 | Paginación de eventos | Parcial (`limite` 1–1000, sin desplazamiento) | S9 · PB-18 | `limite` + `desplazamiento` (o cursor) y un `total` real. Hoy `total` cuenta lo devuelto. Si el volumen lo pide antes, adelantar a S8. |
| 5 | Filtro por usuario en la bitácora | No | S9 · PB-18 | Junto con los otros filtros que el panel pida (período, RUC, `tipo_actor`). |
| 6 | Nombre de archivo en todos los eventos | No | S8 | Se resuelve en la consulta (uniendo con la planilla o guardándolo en `metadata`) y no cambia el esquema. Para planillas borradas el nombre solo existe en `metadata` de carga, reemplazo y borrado. |
| 7 | Período en CSV/Excel | No | S8 · apoyo a PB-19 | Si falta, `periodo` sigue completándose con el mes actual y no se reporta. Propuesta: no inventarlo, reportarlo en `problemasPlanilla` como ya se hace con el PDF. Cambia el comportamiento de la carga: lo valida el equipo. |
| 8 | Detalle de una planilla borrada para el auditor | No (hoy responde `404`, y es intencional) | S9 · PB-18 | Los eventos sí se ven. Propuesta: o se mantiene el `404` o se devuelve una ficha mínima desde `PLANILLA_ELIMINADA`. Decidir con el PO. |
| 9 | Página 404 en rutas inexistentes | No | S8 | Ruta comodín en `src/server.ts` que sirva `public/404.html` y deje `404` JSON bajo `/api`. Cambio pequeño. |

**Falta para S9: otros puntos que Frontend no listó y que Backend propone cerrar antes de congelar el contrato del panel (S9 · PB-18):**

- Unificar los nombres de campos: los eventos salen en snake_case y planillas y organizaciones en camelCase. Cambio incompatible: mejor antes de que el panel lo consuma.
- `GET /api/auditoria/planillas/:id` reverifica la integridad y puede registrar un evento `SISTEMA`; Seguridad debe aceptarlo o moverlo a un `POST` aparte.
- `total` inconsistente entre rutas, y errores sin `codigo` estable (solo `mensaje`).
- La integridad del listado es el último estado guardado: «verificada hoy» pediría reverificar periódicamente.
- Ordenación elegible, hoy fija (más reciente primero).
- Alta de auditores reales: el login exige una membresía activa en una organización de tipo `CSS`, y hoy solo existe la de pruebas (decisión del PO).
- Revisión de Seguridad del modelo de permisos y de los datos que ve el auditor.

---

## 7. Referencia de rutas

No hay un segundo contrato de API. Las rutas, parámetros, formas de respuesta y códigos de error están en `docs/sprint7/CONTRATO-API-FRONTEND-S7.md`; el plan de Frontend, en `docs/sprint7/PLAN-FRONTEND-PREMIUM-S7.md`.
