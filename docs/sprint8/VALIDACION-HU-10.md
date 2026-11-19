# VALIA · Validación de HU-10 (Sprint 8)

> Para el PO. HU-10: *"Como administrador de la organización, quiero crear usuarios de mi organización, asignarles roles y elegir con qué organización trabajo cuando pertenezco a varias, para controlar quién usa VALIA y qué puede hacer cada persona."*
>
> Estado (2026-11-19): el frontend está adaptado al **backend real** del Sprint 8 (`CONTRATO-API-FRONTEND-S8.md` describe su contrato) y se **probó contra él** (`http://localhost:3999`, PostgreSQL local). Los puntos que dependen de decisiones o rutas que el backend no tiene están en "Pendiente".

Leyenda: **FE** = frontend (presentación y comodidad); **BE** = backend (el que manda).

## Cómo probar contra el backend real

1. Backend: `VALIA-preview/real.cmd` (PostgreSQL local en 5544 + `http://localhost:3999`), con las migraciones 001–010.
2. El repo **no** trae un administrador ni a nadie en dos organizaciones. Para la prueba se creó **solo en la base local** (no va al repo) un script al estilo de `pruebas-seguridad/seed-auditor.sql`:
   - `admin@tecnologiaistmena.test` / `Valia123!` → `ADMIN_EMPRESA` en *Tecnología Istmeña, S.A.* y en *Otra Empresa, S.A.* (permite probar el selector).
   - `rol.superior@tecnologiaistmena.test`: elaborador + `AUDITOR_CSS` en Tecnología Istmeña (para `ROL_SUPERIOR`).
   - `bloqueado.global@tecnologiaistmena.test`: `usuarios.estado = INACTIVO`, membresía `INACTIVA` (para `USUARIO_BLOQUEADO`).
   - Más los usuarios que crean las pruebas (`fe.s8.*`, `luz.ramos@…`). Existentes del repo: `carlos@tecnologiaistmena.com` (elaborador), `ana@otraempresa.com`, `auditor@css-pruebas.test`; clave `Valia123!`.
3. Iniciar sesión en `http://localhost:3999/login.html`.

## Cuentas del servidor simulado

Arranque: `node VALIA-preview/mock-server.cjs <ruta a VALIA/public> 4174`. Clave de todas: `Valia-Demo-2026`. Imita el contrato real (incluida la CSP).

| Cuenta | Para probar |
|---|---|
| `admin@demo.test` | Administrador en **dos organizaciones** (selector, gestión de usuarios) |
| `elbis.vallejos@istmena.test` | Administrador y elaborador (único administrador de su organización si se demote a `admin@demo.test`) |
| `elaborador@demo.test` | Sin permisos de administración (403) |
| `inactivo@demo.test`, `sinorg@demo.test` | Login **401 genérico** (como el real: no se distingue) |
| `auditor@css.test` | Auditor (no ve "Usuarios") |
| cualquier correo con clave `mal` | Fallos de login; al 6.º intento, `429 "Demasiados intentos."` (15 min; `VALIA_BLOQUEO_SEG` lo acorta) |

## Criterios

| # | Criterio de HU-10 | Estado | Cómo se probó (backend real) |
|---|---|---|---|
| 1 | Solo gestiona usuarios de las organizaciones donde es administrador | **Cumple** | `/api/usuarios` filtra por la organización de la sesión: en Tecnología Istmeña lista 5–6 personas, en Otra Empresa 2 (`admin@…` y `ana@…`). El frontend no envía ningún id de organización. Desactivar a alguien de otra organización → `404 USUARIO_NO_ENCONTRADO` (+ evento `ORGANIZACION_AJENA`). |
| 2 | Puede **crear** usuarios | **Cumple** | UI: crea "Luz Ramos" y aparece en la lista; `POST` por API → `201 { usuarioId }`. Correo repetido (también con mayúsculas) → `409 EMAIL_EXISTENTE` bajo el campo; contraseña corta → validación del cliente y `400` del servidor. |
| 3 | Puede **desactivar** (y reactivar) | **Cumple** | UI y API. Tras desactivar: la sesión abierta del usuario recibe `401`, un login nuevo da `401` y la lista muestra "Desactivado"; tras reactivar vuelve a iniciar sesión. Reactivar a alguien inactivo en todo el sistema → `409 USUARIO_BLOQUEADO` (aviso visible). |
| 4 | Puede **asignar los roles disponibles** | **Cumple** | UI: dar y quitar `ADMIN_EMPRESA`. `rolesAsignables` = `ELABORADOR_EMPRESA`, `ADMIN_EMPRESA`; solo esos se ofrecen. |
| 5 | Sin otorgarse privilegios superiores | **Cumple (BE)** | `PUT roles ["AUDITOR_CSS"]` y `POST` con ese rol → `403 ROL_NO_ASIGNABLE`; rol inexistente → `400 ROL_INVALIDO`; gestionar a quien tiene un rol de la CSS → `403 ROL_SUPERIOR` (la interfaz deshabilita esas acciones en su fila). |
| 6 | Sin dejar a la organización sin administrador activo | **Cumple (BE)** | El único administrador intentando quitarse el rol o desactivarse → `409 ULTIMO_ADMINISTRADOR` (mensaje visible). La interfaz además lo impide. **Ojo:** el backend sí deja a un administrador desactivarse o quitarse el rol a sí mismo si hay otro. |
| 7 | Sin permisos administrativos → **403** | **Cumple** | `carlos@…` (elaborador) y el auditor reciben `403 "No tienes permiso para esta acción."` en `/api/usuarios`; en `usuarios.html` el elaborador ve "No tienes permiso para gestionar usuarios" (sin llamar a la API) y no ve el enlace. |
| 8 | Con varias organizaciones, **elige la activa** | **Cumple** | Menú de usuario → "Organización activa" con los nombres reales (solo con más de una). Al cambiar: recarga, el encabezado y el aviso muestran "Otra Empresa, S.A." y las pantallas pasan a sus datos. `organizacion-activa` ajena → `403`, no UUID → `400`. |
| 9 | Las consultas usan la organización activa **de la sesión** | **Cumple** | Tras cambiar a Otra Empresa, `/api/planillas` pasa de 9 a 0 planillas y `/api/usuarios` lista otras personas. |
| 10 | Desactivar impide nuevos logins y revoca sesiones | **Cumple (BE)** | Ver criterio 3. El backend revoca **todas** las sesiones del usuario (también de otras organizaciones): a confirmar. |
| 11 | Los cambios administrativos **quedan en la bitácora** | **Pendiente** | El backend los registra en `eventos_sospechosos` (`USUARIO_CREADO`, `ROLES_CAMBIADOS`…), pero **no hay ruta de consulta**: el frontend no muestra nada. |

## Mensajes y PB-13 (frontend)

| Situación | Resultado (real) | Estado |
|---|---|---|
| 5 fallos de login con el mismo correo (existente o no) | 6.º intento: `429 "Demasiados intentos."` → aviso "Acceso bloqueado temporalmente… Espera unos minutos (hasta 15)", **sin cuenta regresiva** (no hay `Retry-After` ni `reintentarEnSegundos`) | Parcial: pendiente BE |
| Usuario desactivado / sin organización | `401` genérico: mismo aviso que una clave errónea | Así lo decide el BE |
| 403 en cualquier acción | Aviso con el mensaje del servidor | Cumple |
| Carga con el mismo nombre que otra planilla (pendiente, corregida **o completada**) | Aviso previo (para una completada dice que ya generó su Excel SIPE) y aviso posterior con `reemplazoDe` (422) / `X-Planilla-Reemplazada` (descarga) | Cumple. Probado: CSV con problemas dos veces (422) y CSV limpio dos veces (descarga). |
| Aviso de privacidad (Gemini) en la carga | Visible en la columna lateral | Texto provisional hasta el documento de Seguridad |
| CSRF | **No existe** en el backend; el cliente es tolerante | Pendiente BE |
| CSP estricta | Todas las páginas (login, index, dashboard, revision, bitacora, profile, usuarios, 404) con empresa, administrador y auditor: **0 violaciones de CSP** en consola | Cumple |

## Fuera de alcance (no se valida)

Recuperación de contraseña por correo, cambio forzado de la contraseña inicial, permisos personalizables, crear organizaciones, invitaciones externas.

## Pendiente de decisión

Ver `CONTRATO-API-FRONTEND-S8.md` §7 (CSRF, `Retry-After`, catálogo de roles, consulta de eventos sospechosos/bitácora administrativa, contraseña inicial, truncado de bcrypt a 72 bytes, alcance de la revocación de sesiones, 404 de rutas desconocidas).

## Apéndice · Carrera de sesión en `revision.html` (deuda del Sprint 7)

Se revisó cómo las páginas esperan `ValiaAuth.listo`. Causa probable corregida: si `crearMenuUsuario` (u otro paso de `auth.js` posterior a `/me`) lanzaba una excepción, el bloque `catch` resolvía `listo` con `null` y `revision.js` hacía `return` dejando la pantalla vacía y sin mensaje. Ahora cada paso de preparación de la interfaz está aislado y `revision.js` muestra "No pudimos confirmar tu sesión…" si `listo` es `null`. **No se logró reproducir** la página vacía como auditor contra el backend real; en esta ronda `revision.html?id=…` abrió sin problemas como auditor y como empresa.
