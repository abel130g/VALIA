# VALIA · Contrato de API que usa el frontend (Sprint 8)

> Estado: **CONTRATO REAL** (PB-13, PB-17, PB-15 · HU-10). Ya no es una propuesta: el frontend se adaptó al backend que el equipo publicó (migración `010_seguridad_usuarios.sql`).
> Fecha: 2026-11-19 · Fuentes leídas: `src/server.ts`, `src/routes/usuarios.ts`, `src/repositories/usuarioRepository.ts`, `src/repositories/seguridadRepository.ts`, `src/service/authService.ts`, `src/service/cabecerasSeguridad.ts`.
> Probado contra `http://localhost:3999` (PostgreSQL local) y contra el servidor simulado `VALIA-preview/mock-server.cjs`, que imita exactamente lo de abajo.

Regla común: si un campo opcional no llega, la interfaz no muestra esa pieza y el resto sigue funcionando. **La interfaz nunca decide permisos**: solo oculta lo evidente; el servidor manda y sus mensajes se muestran tal cual (si no contienen detalles internos). El frontend **nunca** envía el id de organización en las consultas: la organización activa vive en la sesión del servidor.

---

## 1. Sesión y organización activa

### 1.1 `GET /api/auth/me`

```json
{ "exitoso": true,
  "usuario": { "nombre": "Marta Quintero", "email": "admin@tecnologiaistmena.test",
               "organizacion": "Tecnología Istmeña, S.A.", "roles": ["ADMIN_EMPRESA"] },
  "organizacionActiva": { "id": "uuid", "nombre": "Tecnología Istmeña, S.A." },
  "organizacionesDisponibles": [ { "id": "uuid", "nombre": "Tecnología Istmeña, S.A." }, { "id": "uuid", "nombre": "Otra Empresa, S.A." } ] }
```

- `organizacionActiva` y `organizacionesDisponibles` vienen **fuera** de `usuario`; no hay roles por organización (`usuario.roles` son los de la organización activa).
- `auth.js` (`normalizarSesion`) los une en un solo objeto (`organizacionId`, `organizaciones`) para el resto de las pantallas.
- El selector de organización (menú de usuario, también en móvil) aparece **solo si hay 2 o más** en `organizacionesDisponibles`; muestra los nombres reales y marca la activa. La organización activa también se ve en el menú y en la ficha del encabezado.
- `obtenerSesion` toma la organización activa guardada en `sesiones.organizacion_activa_id`; si esa membresía ya no está activa, cae en la primera membresía activa.

### 1.2 `POST /api/auth/organizacion-activa` `{ organizacionId }`

| Caso | Respuesta | Qué hace el frontend |
|---|---|---|
| Éxito | `200 { exitoso, usuario, organizacionActiva }` | Guarda un aviso, recarga la página (o vuelve al historial si estaba en el detalle de una planilla, que es de la organización anterior) y muestra "Organización activa: X". |
| No pertenece / membresía inactiva | `403 { mensaje: "No perteneces a esa organización." }` (**sin `codigo`**; el backend registra el evento `ORGANIZACION_AJENA`) | Aviso de error con el `mensaje`; el selector queda como estaba. |
| `organizacionId` no es UUID | `400 { mensaje: "organizacionId no es válido." }` | Aviso con el `mensaje`. |
| Ruta inexistente (404/405) | — | Solo para un backend anterior: retira el selector y avisa. |

### 1.3 CSRF — **no existe en el backend**

No hay `GET /api/auth/csrf`, ni `csrfToken` en `/me`, ni validación de `X-CSRF-Token`. La cookie es `HttpOnly; SameSite=Lax` (`Secure` solo en producción), que cubre parte del riesgo pero no todo. El soporte del frontend (`public/api.js`) sigue **tolerante**: sin token no envía cabecera y no hace peticiones extra; si algún día llega `csrfToken` o un `403 CSRF_INVALIDO`, se usa/reintenta una vez. **Pendiente (Backend/Seguridad):** implementarlo o decidir no hacerlo.

---

## 2. Login — `POST /api/auth/login`

| Caso | Respuesta real | Frontend |
|---|---|---|
| Credenciales inválidas | `401 { exitoso:false, mensaje: "Correo o contraseña incorrectos." }` | Muestra el mensaje. (Sin `codigo` ni `intentosRestantes`: no se anuncian intentos restantes.) |
| Usuario **desactivado** o **sin organización activa** | **El mismo `401` genérico** (`iniciarSesion` devuelve `null`) | Indistinguible de una clave errónea: no se puede dar un mensaje propio. Así no se revela si la cuenta existe. |
| Bloqueo (5 fallos por ip + correo) | `429 { exitoso:false, mensaje: "Demasiados intentos." }` — **sin** `Retry-After` ni `reintentarEnSegundos` | "Acceso bloqueado temporalmente… espera unos minutos (hasta 15)"; el botón sigue habilitado (no se inventa un plazo). |
| Datos faltantes | `400 { mensaje: "Correo y contraseña son obligatorios." }` | Muestra el mensaje. |
| 5xx / red | — | Mensajes de conexión / "problema inesperado". |

El contador es **persistente en base** (`valia.intentos_login`, clave = SHA-256 de `ip|correo`, exista o no el usuario). La ventana es de 15 min **desde el primer fallo**; el bloqueo dura hasta el final de la ventana (puede ser menos de 15 min para quien falla el 5.º intento tarde). Un acceso correcto borra el contador. El 429 se aplica antes de verificar la clave: con la cuenta bloqueada ni la clave correcta entra.

El frontend ya tolera `Retry-After` / `reintentarEnSegundos` / `intentosRestantes` / `USUARIO_INACTIVO` si algún día llegan, pero hoy **nada de eso existe**.

---

## 3. Gestión de usuarios — `/api/usuarios` (solo `ADMIN_EMPRESA`, organización activa)

Pantalla `usuarios.html`. Enlace "Usuarios" solo para `ADMIN_EMPRESA` (nunca para el auditor). El router va detrás de `autenticar` + `requerirRol("ADMIN_EMPRESA")`: cualquier otro rol recibe `403 { mensaje: "No tienes permiso para esta acción." }` (sin `codigo`). Un `:id` que no es UUID responde `404 { mensaje: "Usuario no encontrado." }` (sin `codigo`).

### 3.1 `GET /api/usuarios`

```json
{ "exitoso": true, "total": 2, "rolesAsignables": ["ELABORADOR_EMPRESA", "ADMIN_EMPRESA"],
  "usuarios": [ { "usuarioId": "uuid", "nombres": "Carlos", "apellidos": "Martínez", "email": "carlos@…", "cargo": "Analista de Planillas",
                  "estado": "ACTIVA", "roles": ["ELABORADOR_EMPRESA"], "ultimoAcceso": "2026-11-19T05:18:29.758Z" } ] }
```

- `estado` es el de la **membresía** (`usuario_organizacion.estado`): `ACTIVA` | `INACTIVA`. No refleja `usuarios.estado` (global): un usuario inactivo en todo el sistema pero con membresía `ACTIVA` se ve "Activo"; ver 3.5.
- No hay `esUstedMismo`: el frontend compara `email` con el de `/me` (sin distinguir mayúsculas) para marcar "Tú" y no permitir desactivarse. No hay `id` de membresía: el identificador es `usuarioId`.
- No hay catálogo de roles: los nombres y descripciones son locales (`ValiaAuth.etiquetaRol` y `usuarios.js`); qué roles se pueden dar lo dice `rolesAsignables` (hoy `ELABORADOR_EMPRESA` y `ADMIN_EMPRESA`).
- Si un usuario tiene algún rol fuera de `rolesAsignables` (p. ej. de la CSS), el backend responde `403 ROL_SUPERIOR` a roles/desactivar/activar: la interfaz deshabilita esas acciones en su fila.

### 3.2 `POST /api/usuarios`

`{ nombres, apellidos, email, cargo?, roles?, password }` → `201 { exitoso:true, usuarioId }`. Reglas del servidor: nombres/apellidos ≤ 100, correo válido ≤ 255, cargo **opcional pero no vacío** (≤ 150: un `""` da 400, por eso el frontend no lo envía si está vacío), roles = arreglo de 1 a 10 códigos (por defecto `["ELABORADOR_EMPRESA"]`), `password` **10 a 72 caracteres** (sin exigir letra ni número). No hay `claveTemporal` ni se obliga a cambiarla: la define el administrador y no se devuelve. El frontend marca `ELABORADOR_EMPRESA` por defecto (mínimo privilegio) y además rechaza más de 72 **bytes** (bcrypt solo usa los primeros 72).

### 3.3 `PUT /api/usuarios/:usuarioId/roles` `{ roles }` → `200 { exitoso:true }` (reemplaza el conjunto)

### 3.4 `POST /api/usuarios/:usuarioId/desactivar` y `/activar` → `200 { exitoso:true }`

Sin objeto usuario: el frontend recarga la lista. **Desactivar** deja la membresía `INACTIVA` y **revoca todas las sesiones de ese usuario** (de cualquier organización: `UPDATE sesiones … WHERE usuario_id`). Verificado: su sesión abierta recibe `401` y no puede volver a entrar (si no tiene otra membresía activa). El diálogo del frontend lo dice así.

### 3.5 Errores (siempre `{ exitoso:false, codigo?, mensaje }`; el frontend muestra el `mensaje`)

| Estado | `codigo` | Cuándo | Dónde se ve |
|---|---|---|---|
| 400 | — | Datos inválidos (mensajes genéricos: "Nombres, apellidos, correo y roles válidos son obligatorios.", "La contraseña debe tener entre 10 y 72 caracteres.", "Se requiere un arreglo no vacío de roles.") | Aviso del diálogo (el 400 **no trae `campos`**: no se puede marcar un campo concreto; la validación del cliente cubre eso antes) |
| 400 | `ROL_INVALIDO` | Un rol no existe | Aviso del diálogo |
| 403 | `ROL_NO_ASIGNABLE` | Asignar un rol fuera de `rolesAsignables` | Aviso del diálogo |
| 403 | `ROL_SUPERIOR` | Gestionar a alguien con un rol que el actor no puede asignar | Toast (la interfaz ya deshabilita esas acciones) |
| 403 | — | Sin `ADMIN_EMPRESA` | Estado "No tienes permiso" (lista) / aviso |
| 404 | `USUARIO_NO_ENCONTRADO` (o sin código si el id no es UUID) | Usuario inexistente o de **otra organización** (misma respuesta; deja el evento `ORGANIZACION_AJENA`) | Toast y recarga de la lista |
| 409 | `EMAIL_EXISTENTE` | Correo ya registrado (**global**, sin distinguir mayúsculas; revela que existe en otra organización) | Bajo el campo correo |
| 409 | `ULTIMO_ADMINISTRADOR` | Quitar el rol o desactivar al último administrador activo | Aviso del diálogo / toast |
| 409 | `USUARIO_BLOQUEADO` | Reactivar a quien está inactivo en todo el sistema (`usuarios.estado`) | Toast |

La interfaz impide, solo por comodidad: desactivarse a uno mismo (el backend **sí lo permite** si hay otro administrador), quitarse el rol de administrador, dejar sin administrador activo y ofrecer roles no asignables.

Sin la ruta (un backend anterior, 404): estado vacío "La gestión de usuarios no está disponible en este servidor". Un usuario sin rol de administrador ve el estado 403 sin llamar a la API.

### 3.6 Un 403 en cualquier otra pantalla

`auth.js` muestra el `mensaje` del servidor en un aviso (si parece seguro). Las pantallas que explican el error por sí mismas pasan `sinAviso403: true` en las opciones de `fetch`.

---

## 4. PB-13 · Aviso de privacidad y CSP

- `index.html`, bloque `#aviso-privacidad` (texto provisional): *"Los archivos PDF se procesan con un servicio externo de inteligencia artificial (Google Gemini). Carga únicamente planillas de tu organización."* Pendiente (Seguridad): documento de tratamiento de datos.
- **CSP estricta** (`cabecerasSeguridad.ts`): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. Se recorrieron todas las páginas con empresa, administrador y auditor **sin ninguna violación de CSP** (ver `VALIDACION-HU-10.md`). Los estilos dinámicos se hacen solo con CSSOM (`element.style.x`), nunca con `style=` ni `<style>`; no hay imágenes `data:`. La prueba `FE-S8-15` lo vigila en el código. Las pantallas en `localhost` no reciben HSTS ni `upgrade-insecure-requests`.

## 5. Carga y reemplazo (PB-12)

Regla del backend (`buscarPlanillaReemplazable`): misma organización, mismo nombre de archivo (sin distinguir mayúsculas) y estado **RECIBIDA, PENDIENTE, CORREGIDA o COMPLETADA** (la más reciente). La anterior se borra dentro de la transacción del guardado; si no se puede (integridad `ALTERADA`), se conserva y no hay reemplazo.

- `422 { …, reemplazoDe: <id> | null }`: siempre presente en el 422 de revisión; `null` si no hubo reemplazo.
- Descarga directa (planilla sin problemas): cabecera `X-Planilla-Reemplazada: <id>` **solo si** el reemplazo se hizo.
- Frontend (`app.js`): **antes** de enviar avisa con la lista de «Mis planillas» (pendiente, corregida o completada; para una completada dice que ya generó su Excel SIPE, que el Excel ya descargado no cambia y que su registro en VALIA se elimina); **después** afirma el reemplazo solo con `reemplazoDe` / `X-Planilla-Reemplazada`. La consulta a la bitácora (`PLANILLA_REEMPLAZADA`) queda solo como respaldo si el 422 no trae el campo, o si la descarga no trae la cabecera pero el aviso previo había anticipado una planilla.
- Eliminar a mano una planilla completada sigue dando `409 PLANILLA_COMPLETADA`; el reemplazo por carga sí la elimina (diferencia de regla de negocio a confirmar con el PO).

## 6. Eventos sospechosos e intentos

Se guardan en `valia.eventos_sospechosos` (`ORGANIZACION_AJENA`, `ESCALADA_DENEGADA`, `BLOQUEO_LOGIN`, `TOKEN_INVALIDO`, `SESION_REVOCADA_REUTILIZADA`, `USUARIO_CREADO`/`DESACTIVADO`/`ACTIVADO`, `ROLES_CAMBIADOS`…) e `intentos_login`. **No hay ninguna ruta de consulta** para el frontend (`/api/auditoria` solo expone planillas y eventos de planilla), así que no se muestra nada. Pendiente (Backend/PO): una ruta de solo lectura para el administrador de seguridad y/o la bitácora administrativa (quién creó, desactivó o cambió roles).

---

## 7. Decisiones pendientes y huecos del backend

| # | Para | Tema |
|---|---|---|
| 1 | Backend/Seguridad | **CSRF** no implementado (ver 1.3). |
| 2 | Backend | **429 sin tiempo**: añadir `Retry-After` y `reintentarEnSegundos` (el frontend ya los usa) — `server.ts:189`. |
| 3 | Backend | **Catálogo de roles**: ruta con `codigo`, `nombre`, `descripcion` (hoy son textos locales). |
| 4 | Backend | **Consulta de eventos sospechosos / bitácora administrativa** para frontend (sección 6). |
| 5 | PO/Seguridad | **Contraseña inicial**: ¿cambio forzado en el primer acceso? Hoy no hay pantalla de cambio de contraseña ni recuperación. |
| 6 | Backend | `password` se valida por caracteres (10–72) pero bcrypt usa 72 **bytes**: una clave con acentos o emojis se trunca en silencio — `src/routes/usuarios.ts:81`. |
| 7 | Backend | `estado` de la lista es el de la membresía; no se informa `usuarios.estado` (global) ni `esUstedMismo`. |
| 8 | Backend | Desactivar revoca las sesiones de **todas** las organizaciones del usuario (`usuarioRepository.ts:268`, `UPDATE sesiones … usuario_id`), aunque solo se desactive en una. Confirmar si es lo deseado. |
| 9 | Backend | Un administrador puede desactivarse o quitarse el rol a sí mismo si hay otro administrador (la interfaz lo impide, el backend no). |
| 10 | Backend | El 400 de `POST /api/usuarios` no indica el campo; un mensaje por campo mejoraría la interfaz. |
| 11 | Seguridad | `EMAIL_EXISTENTE` revela correos de otras organizaciones. |
| 12 | Backend | Usuario inactivo / sin organización → 401 genérico: bien para no revelar cuentas, pero el usuario no sabe por qué no entra. |
| 13 | PO | Reemplazo de una planilla **completada** por carga vs. `409 PLANILLA_COMPLETADA` al eliminarla a mano. |
| 14 | Backend | Rutas desconocidas (`/algo.html`) responden la página de error por defecto de Express, no `404.html` (`server.ts:114` solo sirve estáticos; no hay manejador de 404). |

## 8. Cómo se probó

Servidor simulado `VALIA-preview/mock-server.cjs` (imita las rutas, formas y códigos de arriba; cuentas de demostración en `VALIDACION-HU-10.md`; `VALIA_CSRF=1` activa un CSRF simulado solo para probar la tolerancia del cliente) y backend real en `http://localhost:3999`. Pruebas estáticas: `src/tests/frontendS8.test.ts`.
