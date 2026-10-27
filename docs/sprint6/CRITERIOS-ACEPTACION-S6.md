# VALIA · Sprint 6 · Criterios de aceptación refinados

**Responsable:** Elbis Vallejos (Product Owner + Frontend)
**Objetivo del Sprint:** llegar al Review #2 con un MVP demostrable de principio a fin.
**Pregunta guía (caso CSS):** ¿cómo reduce VALIA los errores de las planillas antes de subirlas a SIPE, sin reemplazar SIPE ni obligar al empleador a cambiar su software de planilla?

Cada criterio debe poder verificarse en la demo o con una prueba automatizada. Si no se puede mostrar, no entra al MVP.

---

## 1. Qué entra al MVP final

| ID | Historia / frente | Entra | Motivo |
|----|-------------------|:-----:|--------|
| PB-08 | Bitácora de eventos (trazabilidad) | ✅ | Pedido explícito del Review #2: quién hizo qué, cuándo y sobre qué planilla |
| HU-06 | Sanitización y errores seguros | ✅ | Ya existe; en S6 se cierran los mensajes visibles al usuario |
| HU-08 | Integridad SHA-256 | ✅ | Ya existe; en S6 se conecta con la bitácora y con el bloqueo visible |
| — | Validación de cuotas CSS (anomalías) | ✅ | Responde directo a la pregunta del caso: errores de cálculo antes de SIPE |
| — | Edición de cuotas declaradas (SS / SE) | ❌ | Fuera de alcance. Si la cuota declarada está mal, se corrige en el archivo y se vuelve a cargar (VALIA reemplaza la versión pendiente) |
| — | Integración real con SIPE | ❌ | Fuera de alcance (plan S6, sección 4) |
| — | Presupuesto / factura Neuronix | ❌ | Pendiente de criterio con el equipo/profesora |

---

## 2. Criterios de aceptación de Sprint 6

### CA-S6-01 · Estados claros
- **Dado** una planilla con errores de datos **o** anomalías de cálculo CSS, **cuando** el empleador la abre, **entonces** ve el estado ("Pendiente de corrección") y el conteo separado: *N errores de datos* y *M anomalías CSS*.
- Una planilla con anomalías **nunca** se presenta como "lista para descargar" ni muestra el botón de descarga.
- Una planilla completada muestra "Completada · solo lectura" y solo permite "Descargar de nuevo".
- **Evidencia:** capturas 01 (antes) vs 03 (después); 07.

### CA-S6-02 · Anomalías explicadas por fila
- Las anomalías se listan por fila con el monto declarado y el esperado ("Seguro Social: declarado 150.00, esperado 117.00 (9.75 % de 1200.00)").
- En la tabla, la fila con anomalía se marca con ⚠.
- **Evidencia:** captura 03 y 04.

### CA-S6-03 · Trazabilidad visible sin sobrecargar
- En la revisión de cada planilla aparece la tarjeta **"Actividad de la planilla"**.
- Por defecto muestra la última acción y los 3 eventos más recientes; "Ver toda la actividad" despliega el resto.
- Cada evento muestra: **qué** pasó (texto entendible), **quién** (usuario o "Sistema VALIA"), **cuándo** (relativo + fecha exacta al pasar el cursor).
- Eventos que se muestran: carga, nueva versión (reemplazo), dato corregido (fila + campo), planilla revalidada, Excel SIPE descargado, integridad verificada, alteración detectada.
- La actividad se actualiza sola después de cada corrección, revalidación o descarga.
- Solo se ven eventos de la organización del usuario (lo garantiza el endpoint `GET /api/planillas/:id/eventos`).
- **Evidencia:** capturas 04, 05, 07, 08, 11.

### CA-S6-04 · Trazabilidad sin exponer datos sensibles
- La interfaz **no** muestra el valor corregido (cédula, NSS, montos) ni huellas SHA-256: solo "Fila 4 · Número de Seguro Social".
- Los nombres y textos que vienen del servidor se escapan (sin XSS).
- **Evidencia:** pruebas FE-S6-02 y FE-S6-05.

### CA-S6-05 · Mensajes de error claros y seguros
- Ningún flujo muestra JSON crudo, trazas, rutas, SQL, nombres de tablas ni códigos HTTP al empleador.
- Errores 5xx → mensaje genérico ("Tus datos no se modificaron…"). 401/403 → texto propio sin detalles.
- Errores 4xx de negocio (p. ej. integridad alterada) se muestran con su mensaje si es seguro.
- Los `alert()` del navegador se reemplazan por avisos dentro de la página.
- **Evidencia:** capturas 02 y 10 (antes) vs 11 (después); pruebas FE-S6-07 a FE-S6-12.

### CA-S6-06 · Bloqueo por integridad entendible
- Si el archivo original fue alterado, la pantalla lo dice, oculta editar/marcar/descargar y explica qué hacer ("vuelve a cargar el archivo original").
- Si la alteración ocurre con la pantalla abierta, el intento de descarga muestra el aviso y la pantalla pasa a bloqueada sin recargar.
- **Evidencia:** captura 11.

### CA-S6-07 · Flujo completo demostrable
- Login → carga → revisión → corrección → revalidación → descarga → historial, con el dataset controlado de `docs/sprint6/dataset-demo/` y el guion `GUION-DEMO-EMPLEADOR.md`.

---

## 3. Definition of Done (aplicada a mi parte)

- [x] Cambios en rama `feature/sprint6-frontend-trazabilidad`, listos para MR hacia la rama de Sprint 6.
- [x] Pruebas nuevas S6 de frontend identificadas por separado: **FE-S6-01 … FE-S6-12 (12/12 PASS)**.
- [x] `npm run build` sin errores.
- [x] Dos o más evidencias reales: capturas antes/después, pantalla final de trazabilidad, flujo navegable.
- [ ] Revisión en MR por el equipo (Diego) y repetición de casos de seguridad sobre la versión final (Wanytchy).
