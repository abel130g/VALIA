# VALIA · Contrato de API que usa el frontend (Sprint 8)

> Estado: **PROPUESTA del frontend** (PB-13, PB-17, PB-15 · HU-10). El backend del Sprint 8 aún no está en GitLab: no existen rutas de usuarios, organización activa ni CSRF.
> Fecha: 2026-11-18 · Fuentes leídas: `src/server.ts`, `src/service/authService.ts`, `database/001_schema.sql`, `database/002_catalogos.sql`.

Igual que en el Sprint 7, el frontend se construyó contra esta propuesta y se probó contra el servidor simulado (`VALIA-preview/mock-server.cjs`, fuera del repositorio). **Con el backend actual todo degrada con elegancia**: sin errores de JavaScript, sin pantallas rotas y con mensajes de "aún no disponible". Si Backend prefiere otra forma, se cambia en un solo sitio (`public/api.js`, `public/auth.js`, `public/usuarios.js`, `public/login.js`).

Regla común: si un campo opcional no llega, la interfaz no muestra esa pieza y el resto sigue funcionando. **La interfaz nunca decide permisos**: solo oculta lo evidente; el servidor es quien manda y sus mensajes se muestran tal cual (si no contienen detalles internos).

---

## 1. Sesión y organización activa

### 1.1 `GET /api/auth/me` (extiende la respuesta actual)

```json
{ "exitoso": true,
  "usuario": {
    "nombre": "Marta Quintero", "email": "admin@demo.test",
    "organizacion": "Distribuidora Istmeña, S.A.",
    "organizacionId": "uuid-de-la-organizacion-activa",
    "roles": ["ADMIN_EMPRESA"],
    "organizaciones": [
      { "id": "uuid", "razonSocial": "Distribuidora Istmeña, S.A.", "tipo": "EMPRESA", "roles": ["ADMIN_EMPRESA"] },
      { "id": "uuid", "razonSocial": "Agroexportadora Chiricana, S.A.", "tipo": "EMPRESA", "roles": ["ADMIN_EMPRESA"] }
    ] },
  "csrfToken": "opcional" }
```

- `organizacion`, `roles` y `organizacionId` describen **la organización activa de la sesión**; `organizaciones` lista las membresías activas (organización activa y membresía activas).
- **Sin `organizaciones` (backend actual)**: el frontend asume una sola organización y no muestra selector.
- `csrfToken` (raíz o dentro de `usuario`) es opcional; ver 1.3.

### 1.2 `POST /api/auth/organizacion-activa`

`{ "organizacionId": "uuid" }` → `200 { "exitoso": true, "usuario": { …mismo formato que /me… } }`.

| Caso | Respuesta | Qué hace el frontend |
|---|---|---|
| Éxito | 200 | Guarda un aviso, recarga la página (o vuelve al historial si estaba en el detalle de una planilla, que pertenece a la organización anterior) y muestra "Organización activa: X". |
| No pertenece / membresía inactiva | `403 { codigo: "ORGANIZACION_NO_PERMITIDA", mensaje }` | Aviso de error con el `mensaje`; el selector queda como estaba. |
| Ruta inexistente (404/405) | — | Retira el selector y avisa "El cambio de organización aún no está disponible". |

**Regla de oro (HU-10):** el frontend **nunca** envía el id de organización en las consultas (`/api/planillas`, `/api/organizacion/*`…). La organización activa vive en la sesión del servidor. El selector solo aparece si hay más de una organización; está en el menú de usuario (también en móvil) y la activa se ve en el menú y en el encabezado.

### 1.3 CSRF (opcional, tolerante)

- El token llega en `/api/auth/me` (`csrfToken`) o se pide con `GET /api/auth/csrf` → `{ "csrfToken": "…" }`.
- Toda petición a `/api/*` que no sea `GET/HEAD/OPTIONS` envía `X-CSRF-Token` **si hay token**. La carga de planillas (XMLHttpRequest) también.
- `403 { "codigo": "CSRF_INVALIDO" }` → el cliente pide un token nuevo (`GET /api/auth/csrf`) **una sola vez** y reintenta. Si la ruta no existe, no reintenta y muestra el 403.
- Sin token ni ruta (backend actual) no se envía nada y nada falla (cero peticiones extra).
- Implementación: `public/api.js` (único punto que decora `fetch`; `auth.js` lo envuelve para 401/403).

---

## 2. Login — `POST /api/auth/login`

| Caso | Respuesta propuesta | Backend actual | Frontend |
|---|---|---|---|
| Credenciales inválidas | `401 { codigo: "CREDENCIALES_INVALIDAS", mensaje, intentosRestantes? }` | `401 { mensaje }` | Muestra el mensaje; con `intentosRestantes` añade "Te quedan N intentos antes de un bloqueo temporal". |
| Bloqueo temporal (5 fallos por ip+correo) | `429 { codigo: "BLOQUEO_TEMPORAL", mensaje, reintentarEnSegundos }` + cabecera `Retry-After` (segundos) | `429 { mensaje: "Demasiados intentos." }` sin cabecera | Con tiempo (cuerpo o cabecera): aviso "Acceso bloqueado temporalmente", cuenta regresiva `mm:ss` y botón deshabilitado hasta que termine. **Sin tiempo**: "Espera unos minutos (hasta 15)" y el botón sigue habilitado (no se inventa un plazo). |
| Usuario desactivado | `403 { codigo: "USUARIO_INACTIVO", mensaje }` | `401` (indistinguible) | "Tu usuario está desactivado. Contacta al administrador de tu organización…". |
| Sin organización activa | `403 { codigo: "SIN_ORGANIZACION_ACTIVA", mensaje }` | `401` | "Tu usuario no tiene una organización activa…". |
| Error de red / 5xx | — | — | Mensajes de conexión / "problema inesperado". |

Accesibilidad: el aviso es `role="alert"`; la cuenta regresiva está oculta a lectores de pantalla y solo se anuncia el minuto restante.

**Decisión pendiente (Seguridad):** devolver `USUARIO_INACTIVO` / `SIN_ORGANIZACION_ACTIVA` permite saber que una cuenta existe. Sugerencia: responderlo **solo si la contraseña es correcta**; con contraseña incorrecta, siempre `401` genérico. El frontend funciona igual con cualquiera de las dos opciones. Hoy el backend no distingue y responde `401`.

---

## 3. Gestión de usuarios (rol `ADMIN_EMPRESA`, organización activa)

Pantalla `usuarios.html`. Enlace "Usuarios" en la navegación solo para `ADMIN_EMPRESA` (nunca para el auditor). Todas las rutas actúan sobre la organización activa de la sesión y exigen `ADMIN_EMPRESA` en ella.

### 3.1 `GET /api/organizacion/usuarios`

```json
{ "exitoso": true, "usuarios": [
  { "id": "uuid de usuario_organizacion", "usuarioId": "uuid", "nombres": "Iván", "apellidos": "Samudio",
    "email": "elaborador@demo.test", "cargo": "Analista de planillas", "estado": "ACTIVA",
    "roles": ["ELABORADOR_EMPRESA"], "ultimoAcceso": "2026-11-18T14:02:00Z", "esUstedMismo": false } ] }
```

`estado` es el de `usuario_organizacion` (`ACTIVA` | `INACTIVA`). `ultimoAcceso` puede ser `null` ("Nunca"). `esUstedMismo` marca la fila con "Tú".

### 3.2 `GET /api/organizacion/roles`

`{ "roles": [ { "codigo": "ELABORADOR_EMPRESA", "nombre": "…", "descripcion": "…", "asignable": true } ] }`. Solo se ofrecen los `asignable: true` (los roles de la CSS no deben ser asignables por un administrador de empresa). Si la ruta falla, el frontend ofrece `ELABORADOR_EMPRESA` y `ADMIN_EMPRESA`; el servidor valida igual.

### 3.3 `POST /api/organizacion/usuarios`

`{ nombres, apellidos, email, cargo, roles: [codigo], claveTemporal }` → `201 { exitoso, usuario }` (misma forma que 3.1). Validación del cliente (el servidor repite la suya): nombres y apellidos obligatorios (≤ 100), correo válido (≤ 255), cargo opcional (≤ 150), al menos un rol, **clave temporal de 10 a 128 caracteres con al menos una letra y un número**. Rol por defecto marcado: `ELABORADOR_EMPRESA` (mínimo privilegio).

### 3.4 `PUT /api/organizacion/usuarios/:id/roles` → `{ roles: [codigo] }` (reemplaza la lista) → `200 { usuario }`

### 3.5 `POST /api/organizacion/usuarios/:id/desactivar` y `/activar` → `200 { usuario }`

Desactivar debe: dejar `usuario_organizacion.estado = INACTIVA`, impedir nuevos inicios de sesión y **revocar las sesiones** (`sesiones.fecha_revocacion`) de esa persona en esa organización. El diálogo de confirmación del frontend lo dice así.

### 3.6 Errores (el frontend muestra siempre el `mensaje` del servidor)

| Estado | `codigo` | Cuándo | Dónde se ve |
|---|---|---|---|
| 400 | `DATOS_INVALIDOS` + `campos: { nombre: mensaje }` | Datos inválidos | Bajo cada campo (`nombres`, `apellidos`, `email`, `cargo`, `claveTemporal`, `roles`) y/o aviso del diálogo |
| 403 | `SIN_PERMISO` | Sin `ADMIN_EMPRESA` | Estado "No tienes permiso" (lista) / aviso (acciones) |
| 403 | `PRIVILEGIO_SUPERIOR` | Asignar un rol que el actor no puede dar | Aviso del diálogo |
| 404 | `USUARIO_NO_ENCONTRADO` | Id de otra organización o inexistente | Aviso; sugiere actualizar |
| 409 | `EMAIL_EXISTENTE` | Correo ya registrado | Bajo el campo correo |
| 409 | `ULTIMO_ADMINISTRADOR` | Quitar el rol o desactivar al último administrador activo | Aviso del diálogo / toast |

Sin API (backend actual → 404, a veces con cuerpo HTML): estado vacío **"La gestión de usuarios estará disponible cuando Backend publique su API (Sprint 8)"**. Un usuario sin rol de administrador ve el estado 403 sin llamar a la API; si el servidor responde 403 en la lista, se muestra su `mensaje`.

Lo que la interfaz impide (solo comodidad): desactivarse a uno mismo, quitarse el rol de administrador, dejar sin administrador activo, ofrecer roles no asignables.

### 3.7 Un 403 en cualquier otra pantalla

`auth.js` muestra el `mensaje` del servidor en un aviso (si parece seguro; si no, el texto genérico). Las pantallas que explican el error por sí mismas pasan `sinAviso403: true` en las opciones de `fetch`.

---

## 4. PB-13 · Aviso de privacidad en la carga

`index.html`, bloque `#aviso-privacidad` (texto provisional, con comentario HTML para ajustarlo): *"Los archivos PDF se procesan con un servicio externo de inteligencia artificial (Google Gemini). Carga únicamente planillas de tu organización."* No afirma que los datos no se usen para entrenamiento ni que se borren. **Pendiente (Seguridad):** documento de tratamiento de datos (qué se envía, retención, condiciones del proveedor) y, si corresponde, un enlace.

## 5. Arreglos del Sprint 7 incluidos

- **Período** (`revision.js`): con `periodoDetectado: null` el chip dice "Período no indicado en el documento (se asumió AAAA-MM)" en tono de aviso. Si la propiedad no existe (planillas antiguas, ficha del auditor) se muestra `periodo` como antes.
- **Bitácora** (`bitacora.js`): el contador dice "N eventos visibles · M cambios de estado automáticos ocultos de 200 recibidos" y el aviso de límite lo explica.
- **Sesión** (`auth.js`/`revision.js`): ver `VALIDACION-HU-10.md` (apéndice).
- **Aviso de reemplazo** (`app.js`, `index.html`, PB-12): la respuesta de `POST /api/planillas` no indica si la carga reemplazó a otra planilla. El frontend avisa **antes de enviar** si en «Mis planillas» hay una con el mismo nombre de archivo (sin distinguir mayúsculas) en estado pendiente o corregida, que es la regla de `buscarPlanillaReemplazable`, y **después** lo confirma solo si la bitácora de la planilla nueva tiene `PLANILLA_REEMPLAZADA` (si la anterior no se pudo borrar, por ejemplo por integridad alterada, no se afirma nada). **Propuesta para Backend:** añadir `reemplazoDe: <id>` al JSON 422 y una cabecera `X-Planilla-Reemplazada` a la descarga directa, para no depender de la bitácora.

---

## 6. Decisiones pendientes

| # | Para | Tema |
|---|---|---|
| 1 | Backend | **Organización activa en sesión**: `sesiones` no tiene columna para ella (hoy `obtenerSesion` toma la primera membresía activa). Hace falta migración (p. ej. `sesiones.usuario_organizacion_id`) y que `obtenerSesion` la use. |
| 2 | Backend | **Bitácora administrativa**: `eventos_planilla.planilla_id` es `NOT NULL`, no sirve para crear/desactivar usuarios ni cambiar roles. Tabla nueva (p. ej. `eventos_administrativos`: actor, organización, objetivo, acción, antes/después, fecha). El frontend no muestra bitácora administrativa este sprint. |
| 3 | PO / Seguridad | **Clave temporal**: ¿se fuerza el cambio en el primer inicio de sesión? Hoy no hay pantalla de cambio de contraseña (el perfil dice que llegará más adelante) ni correo de recuperación (fuera de alcance). Propuesta: campo `debeCambiarClave` en usuarios y pantalla de cambio al entrar. |
| 4 | Seguridad | Política de contraseña (propuesta: 10–128, letra y número) y si `claveTemporal` puede viajar en el cuerpo (hoy sí, por HTTPS). |
| 5 | Seguridad | `USUARIO_INACTIVO` solo con contraseña correcta (ver §2). |
| 6 | Seguridad | `EMAIL_EXISTENTE` revela que un correo existe (incluso en otra organización). Alternativa: mensaje genérico. |
| 7 | Backend | Un usuario con varias membresías: ¿`desactivar` afecta solo la organización activa (propuesto) o la cuenta global (`usuarios.estado`)? |
| 8 | Backend | Registrar los 403/429 (intentos y bloqueos) para PB-17 y exponer `reintentarEnSegundos` + `Retry-After` en el 429 del login. |
| 9 | Backend | Rutas CSRF (`GET /api/auth/csrf`, validación `X-CSRF-Token`) o decisión de no implementarlas (SameSite=Lax ya cubre parte del riesgo). |
| 10 | PO | ¿Un administrador puede ver usuarios desactivados mucho tiempo? Hoy se listan todos con filtro de estado. |

## 7. Cómo se probó

Servidor simulado `VALIA-preview/mock-server.cjs` (bloqueo tras 5 fallos con `Retry-After`, CSRF con reintento, organización activa con dos organizaciones, reglas de último administrador y privilegio superior, usuario inactivo) y backend real en `http://localhost:3999` (empresa `carlos@tecnologiaistmena.com` y auditor `auditor@css-pruebas.test`). Ver `VALIDACION-HU-10.md`.
