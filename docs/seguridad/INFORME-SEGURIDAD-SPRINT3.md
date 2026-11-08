# Informe de Seguridad — VALIA

**Responsable:** Wanytchy Joseph (Seguridad)
**Caso:** #7 — Caja de Seguro Social y Empleadores
**Sprint:** 3
**Alcance:** seguridad de carga y procesamiento de planillas (endpoint `POST /api/planillas` y endpoints de consulta, corrección, descarga y eliminación).
**Método:** revisión de código + pruebas dinámicas contra la API en ejecución (equivalente a lo que se intercepta con Burp Suite) + pruebas automáticas incorporadas al pipeline.

---

## 1. Resumen

Se auditó el flujo completo de VALIA contra los 14 puntos del checklist de seguridad de carga y procesamiento. Se encontraron **2 vulnerabilidades críticas, 1 media y 1 baja**, todas corregidas y con pruebas automáticas que impiden que reaparezcan. El resto de los puntos ya se comportaba de forma segura y se documenta como evidencia.

| Estado | Cantidad |
|---|---|
| 🔴 Crítica | 2 (corregidas) |
| 🟠 Media | 1 (corregida) |
| 🟡 Baja | 1 (corregida, defensa en profundidad) |
| ✅ Ya seguro | 6 puntos verificados |

Las pruebas automáticas pasan: **36/36** (`npm test`), incluidas 5 pruebas nuevas de seguridad.

---

## 2. Vulnerabilidades encontradas y corregidas

### 🔴 V-01 — Path Traversal en lectura de archivos (HU-06, HU-08)

- **Endpoint:** `GET /api/planillas/:id`
- **Causa:** el `id` de la URL se usaba directamente para construir la ruta del archivo en disco (`uploads/<id>.json`) sin validación.
- **Prueba (petición):** `GET /api/planillas/..%2Fpackage`
- **Resultado antes:** HTTP 200 devolviendo el contenido de `package.json` del servidor. También `..%2Ftsconfig` devolvía `tsconfig.json`. Un atacante podía leer archivos internos del servidor.
- **Corrección:** el `id` se valida contra un patrón estricto (`^[A-Za-z0-9_-]{1,120}$`, exactamente lo que genera el sistema) y, como defensa en profundidad, se comprueba que la ruta resuelta quede dentro de la carpeta `uploads`.
- **Resultado después:** HTTP 404 "Planilla no encontrada", sin fuga.

### 🔴 V-02 — Path Traversal en borrado de archivos (HU-06, HU-08)

- **Endpoint:** `DELETE /api/planillas/:id`
- **Causa:** la misma ruta sin sanitizar en la función de eliminación.
- **Prueba:** `DELETE /api/planillas/..%2Fpackage`
- **Resultado antes:** HTTP 200 "Planilla eliminada" y **`package.json` borrado del servidor**. Permitía destruir archivos del proyecto (config, código).
- **Corrección:** misma validación de `id` que V-01.
- **Resultado después:** HTTP 404, `package.json` intacto.

### 🟠 V-03 — Denegación de servicio por archivo con muchas filas (HU-01)

- **Endpoint:** `POST /api/planillas`
- **Causa:** un archivo con formato válido pero con cientos de miles de filas (dentro del límite de 15 MB) se normalizaba fila por fila y bloqueaba el servidor durante minutos. Además, el límite del backend (15 MB) no coincide con el del frontend (5 MB).
- **Prueba:** CSV de ~2,3 MB con 60 000 filas.
- **Resultado antes:** el servidor quedaba colgado más de 2 minutos, sin responder a otras peticiones.
- **Corrección:** se rechazan archivos con más de **20 000 filas de datos** antes de procesarlos (HTTP 413).
- **Resultado después:** rechazo en 0,7 s y el servidor sigue respondiendo.

### 🟡 V-04 — Inyección de fórmulas en el Excel de salida (HU-06, defensa en profundidad)

- **Componente:** generación del Excel SIPE.
- **Causa:** si una celda de texto (nombre, documento) empezara con `=`, `+`, `-` o `@`, Excel la interpretaría como fórmula al abrir el archivo (CSV/Excel injection), pudiendo ejecutar acciones en la máquina de quien lo abra.
- **Estado real:** la validación de texto actual ya bloquea estos valores, así que hoy no llegan al Excel. Se corrige igualmente como defensa en profundidad por si una validación se afloja en el futuro.
- **Corrección:** las celdas de texto que empiezan con un carácter peligroso se exportan con un apóstrofo delante, que Excel trata como texto literal.

---

## 3. Puntos del checklist ya seguros (verificados)

| # | Punto | Resultado |
|---|---|---|
| 2 | Archivos permitidos (CSV/XLSX/PDF) | Se procesan correctamente. |
| 3 | Archivos no permitidos | `.docx`/`.exe` rechazados con mensaje claro, el servidor no cae. |
| 5 | Validación de MIME real | Un `.exe` o PDF renombrado a `.csv`/`.xlsx` se rechaza por **firma de bytes**, no por lo que declara el cliente (HTTP 415). |
| 6 | Nombres de archivo maliciosos | Nombres con `../`, `;rm -rf`, `<script>` o de 300 caracteres se manejan de forma controlada; el nombre de descarga se sanitiza. |
| 8 | Verificar que no se expongan datos sensibles | Los errores internos ya **no** devuelven `detalle` con rutas, modelo de IA ni URLs de Google (se corrigió antes, en el refactor). El frontend escapa el HTML: no hay XSS. |
| 9 | Información devuelta ante errores | Respuestas JSON con código y mensaje para el usuario; el detalle técnico queda solo en el log del servidor. |

---

## 4. Cómo reproducirlo con Burp Suite Community

> Objetivo: interceptar una petición de VALIA y manipularla para demostrar (y luego confirmar que se corrigió) el Path Traversal. Es la evidencia de seguridad del Sprint 3.

**Preparación**
1. Levanta VALIA: `npm run dev` (queda en `http://localhost:3000`).
2. Abre Burp Suite Community → pestaña **Proxy** → **Intercept is on**.
3. Configura el navegador para usar el proxy de Burp (`127.0.0.1:8080`), o usa el navegador embebido de Burp (**Proxy → Open Browser**), que ya viene configurado.

**Demostrar el Path Traversal (en la versión vieja)**
4. En ese navegador, entra a `http://localhost:3000` y sube una planilla cualquiera para que exista al menos una.
5. Ve a **Proxy → HTTP history**, busca una petición `GET /api/planillas/...` y mándala a **Repeater** (clic derecho → *Send to Repeater*).
6. En Repeater, cambia la línea de la petición a:
   ```
   GET /api/planillas/..%2Fpackage HTTP/1.1
   ```
7. Pulsa **Send**. En la versión sin corregir, la respuesta trae el `package.json` (HTTP 200). Captura eso: es la evidencia del hallazgo.
8. Prueba también `DELETE /api/planillas/..%2Fpackage` (cambia el método en Repeater con clic derecho → *Change request method*).

**Confirmar la corrección**
9. Con el código corregido, repite el paso 7: ahora la respuesta es **HTTP 404 "Planilla no encontrada"** y ningún archivo se borra. Captura el antes y el después.

**Otras pruebas útiles en Burp**
- **MIME spoofing:** en Repeater, toma un `POST /api/planillas`, cambia el `Content-Type` de la parte del archivo a `text/csv` pero con bytes de `.exe` (`MZ...`). Debe responder **415** ("El contenido del archivo no corresponde…").
- **Fuga en errores:** provoca un 500 y verifica que la respuesta **no** contenga rutas del servidor ni el modelo de Gemini.

> Guarda de cada prueba: la petición (Request), la respuesta (Response), el código HTTP y una nota de PASSED/FAILED. Evita que las capturas muestren la API Key o el `.env`.

---

## 5. Reporte y asignación de hallazgos (último punto del checklist)

| Hallazgo | Área responsable de la corrección | Estado |
|---|---|---|
| V-01 Path traversal lectura | Seguridad (Wanytchy) + Backend (Miriam) | Corregido |
| V-02 Path traversal borrado | Seguridad (Wanytchy) + Backend (Miriam) | Corregido |
| V-03 DoS por muchas filas | Seguridad + Backend | Corregido |
| V-04 Inyección de fórmulas | Seguridad | Corregido (defensa en profundidad) |
| Inconsistencia límite 5 MB (frontend) vs 15 MB (backend) | Backend + PO (Elbis) | **Pendiente de decisión**: unificar el límite de tamaño. |
| API Key filtrada en la rama `qa/elbis-validacion` | DevOps (Diego) + quien generó la key (Elbis) | **Pendiente**: revocar la key en Google AI Studio y limpiar/borrar la rama. |

---

## 6. Mecanismos de seguridad aún pendientes (siguientes sprints)

Del backlog de tu rol (HU-06, HU-07, HU-08, PB-05, PB-08) todavía falta implementar:

- **Autenticación y control de acceso por rol (HU-07):** hoy cualquiera que llegue a la API puede leer, corregir, descargar o borrar cualquier planilla. Falta JWT y roles (empleador, CSS, auditor).
- **Hash de integridad (HU-08):** falta calcular y verificar un hash de cada planilla para detectar alteraciones durante el procesamiento.
- **Registro y trazabilidad (PB-08):** falta un log de acciones (quién cargó, corrigió, descargó o eliminó, y cuándo).
- **Límite de peticiones (rate limiting):** para frenar abuso y automatización de ataques.

---

## 7. Pruebas automáticas incorporadas

Se agregó `src/tests/seguridad.test.ts` al pipeline (`npm test`), que comprueba:
- que un `id` con `../`, `..\`, barras, puntos o espacios se rechaza;
- que un `.exe` disfrazado de `.csv` se rechaza;
- que el Excel neutraliza celdas de texto que empiezan con fórmula.

Así, si alguien vuelve a introducir el fallo, el pipeline de GitLab CI lo detecta antes del merge.
