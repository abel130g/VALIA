# Informe de Seguridad — VALIA · Sprint 5

**Responsable:** Wanytchy Joseph (Seguridad)
**Historias:** HU-06 / PB-05 (Sanitización) · HU-08 / PB-07 (Integridad SHA-256)
**Rama probada:** `feature/integridad-sanitizacion` (implementación de Miriam Angulo)
**Método:** pruebas dinámicas contra la API en ejecución con PostgreSQL, usando dos organizaciones distintas. Se automatizaron en `pruebas-seguridad/pruebas-sprint5.mjs` para repetirlas en cada cambio. Las peticiones son las mismas que se interceptan y modifican en Burp Suite (sección 5).

---

## 1. Resumen

| | |
|---|---|
| Casos de prueba definidos y ejecutados | **40** |
| Resultado final | **40/40 PASSED** |
| Hallazgos nuevos | **2** (1 medio, 1 bajo) · corregidos y re-verificados |
| Pruebas unitarias del proyecto | 46/46 (`npm test`) |

Primera ejecución: **36/40**. Fallaron 4 casos que revelaron los hallazgos V-05 y V-06. Después de corregirlos, **40/40**.

---

## 2. Casos de ataque definidos (qué debe sanitizarse o rechazarse)

| Categoría | Casos | Comportamiento esperado |
|---|---|---|
| **Integridad (HU-08)** | I-01 … I-10: carga, monto modificado en el original, alteración de 1 byte, original borrado, restauración, descarga y edición de una planilla alterada | Íntegra → `VERIFICADA`; cualquier cambio → `ALTERADA`; descarga y edición bloqueadas con 409 |
| **Control de acceso** | A-01 … A-09: sin sesión, cookie manipulada, token inventado, otra organización consulta/descarga/edita/elimina, historial | 401 sin sesión válida; 404 para otra organización (no se revela que existe); la planilla queda intacta |
| **Manipulación de parámetros** | P-01 … P-08: `../` y SQL en el id, id no UUID, índice negativo/fuera de rango/no numérico, campo no permitido, `__proto__` | 404 o 400 controlado, nunca 500 ni detalles internos |
| **Payloads (HU-06)** | S-01 … S-09: `<script>`, fórmula de Excel, SQL y comandos en campos; nombre legítimo con tildes; .exe disfrazado; .exe; 60 000 filas | Rechazado, o marcado como error con la descarga bloqueada; los datos legítimos se conservan |
| **Errores seguros** | E-01 … E-04: JSON malformado, SQLi en login, tipos inesperados, 6 intentos fallidos | 4xx sin trazas, SQL ni rutas; bloqueo 429 por fuerza bruta |

Los resultados de cada caso están en `resultados-sprint5.md` (se regenera en cada ejecución).

---

## 3. Verificación de integridad (criterio de HU-08)

| Prueba | Resultado |
|---|---|
| Planilla recién cargada | `VERIFICADA` |
| Se cambia un sueldo (1000 → 9000) directamente en `storage/originales/<uuid>` | `ALTERADA`, también en el historial |
| Descargar o editar la planilla alterada | **409 INTEGRIDAD_ALTERADA** (bloqueado) |
| Se agrega un solo byte al archivo | `ALTERADA` |
| Se borra el archivo original | `ALTERADA` (no se da por íntegra) |
| Se restaura el archivo exacto | `VERIFICADA` |
| Otra organización intenta consultar la integridad | 404, la consulta respeta la organización |

**Conclusión:** la huella SHA-256 detecta cualquier alteración del archivo original, y una planilla alterada no se puede descargar ni editar.

---

## 4. Hallazgos y correcciones

### 🟠 V-05 — Error 500 al manipular el id de la planilla
- **Endpoint:** `GET / PATCH / DELETE /api/planillas/:id` y sus subrutas.
- **Prueba:** `GET /api/planillas/..%2F..%2Fpackage`, `GET /api/planillas/1' OR '1'='1`, `GET /api/planillas/abc`.
- **Antes:** **HTTP 500**. El id llegaba sin validar a PostgreSQL y fallaba con `invalid input syntax for type uuid`. La respuesta no exponía detalles, pero un atacante podía distinguir ids válidos de inválidos y llenar el log de errores.
- **Corrección (`src/server.ts`):** `app.param("id")` rechaza con 404 cualquier id que no sea UUID, antes de consultar la base de datos.
- **Después:** **HTTP 404** "Planilla no encontrada." (P-01, P-02 y P-03 en PASSED).

### 🟡 V-06 — JSON malformado responde como error del servidor
- **Prueba:** `POST /api/auth/login` con el cuerpo `{malformado`.
- **Antes:** **HTTP 500** "Ocurrió un error interno en el servidor."
- **Corrección (`src/server.ts`, manejador de errores):** si el error es de parseo de JSON (`entity.parse.failed`), responde **400** "El cuerpo de la petición no es JSON válido."
- **Después:** **HTTP 400** (E-01 en PASSED).

### Observaciones (sin vulnerabilidad, para el backlog)
- **Payloads en la edición de campos (S-01 … S-04):** el servidor **no rechaza** `<script>`, fórmulas o SQL al editar un nombre. Los guarda **marcados como error de validación**, y la planilla queda bloqueada para descarga (400) hasta corregirlos. El SQL no se ejecuta porque las consultas son parametrizadas (S-09), y el frontend escapa el HTML. El riesgo queda neutralizado. Como defensa en profundidad, se recomienda rechazar estos valores en la entrada con 400.
- **Bloqueo por fuerza bruta:** usa la clave `IP + correo` y vive en memoria, así que se reinicia al reiniciar el servidor y no frena a quien prueba muchos correos distintos desde la misma IP. Es aceptable para el alcance actual; para producción conviene un límite por IP persistente.
- **proxy-addr (npm audit, crítico):** sigue pendiente aplicar la versión corregida. La vulnerabilidad solo aplica si se configura `trust proxy` con subredes IPv6 mapeadas, cosa que VALIA no hace hoy.

---

## 5. Cómo reproducirlo con Burp Suite Community (evidencia manual)

1. `npm run dev`, abre Burp → **Proxy → Open Browser** → `http://localhost:3000`, inicia sesión y abre una planilla.
2. En **Proxy → HTTP history**, envía `GET /api/planillas/<uuid>` a **Repeater**.
3. **Manipulación de parámetros:** cambia el id por `..%2F..%2Fpackage` → **404**. Captura la petición y la respuesta.
4. **Sesión manipulada:** cambia un carácter de la cookie `valia_sid` → **401**.
5. **IDOR:** inicia sesión con `ana@otraempresa.com` en otra ventana, copia su cookie al Repeater con el id de una planilla de Carlos → **404**.
6. **Integridad:** cambia un monto en `storage/originales/<uuid>` con el Bloc de notas, recarga el detalle → *Alteración detectada*; intenta descargar → **409**.

Guarda de cada caso la petición, la respuesta y el código HTTP. Que no se vean la cookie completa, la API Key ni el `.env`.

---

## 6. Cómo ejecutar las pruebas automáticas

```bash
# 1) Una sola vez: segunda organización para la prueba IDOR (solo desarrollo)
psql -U <usuario> -d <base> -f pruebas-seguridad/seed-segunda-organizacion.sql
# 2) Archivos de ataque
node pruebas-seguridad/generar-pruebas.mjs
# 3) Con el servidor corriendo (npm run dev), en otra terminal:
#    PowerShell:  $env:USUARIO_B="ana@otraempresa.com"
node pruebas-seguridad/pruebas-sprint5.mjs
```
