# VALIA · Validación de HU-10 (Sprint 8)

> Para el PO. HU-10: *"Como administrador de la organización, quiero crear usuarios de mi organización, asignarles roles y elegir con qué organización trabajo cuando pertenezco a varias, para controlar quién usa VALIA y qué puede hacer cada persona."*
>
> Estado: el frontend está listo contra la propuesta `CONTRATO-API-FRONTEND-S8.md`. El backend del Sprint 8 **aún no existe**: los criterios marcados "Backend" solo se pueden validar de verdad cuando Backend publique su API. Mientras tanto se prueban con el servidor simulado.

Leyenda: **FE** = lo cubre el frontend (solo presentación y comodidad); **BE** = depende del backend (el que manda); **FE+BE** = ambos.

## Cuentas de demostración (servidor simulado)

Arranque: `node VALIA-preview/mock-server.cjs <ruta a VALIA/public> 4174`. Clave de todas: `Valia-Demo-2026`.

| Cuenta | Para probar |
|---|---|
| `admin@demo.test` | Administrador en **dos organizaciones** (selector, gestión de usuarios) |
| `elbis.vallejos@istmena.test` | Administrador y elaborador de una organización |
| `elaborador@demo.test` | Sin permisos de administración (403) |
| `inactivo@demo.test` | Usuario desactivado (login 403) |
| `sinorg@demo.test` | Sin organización activa (login 403) |
| `auditor@css.test` | Auditor (no ve "Usuarios") |
| cualquier correo con clave `mal` | Fallos de login; al 6.º intento, bloqueo (60 s en el simulado, 15 min en el real) |

## Criterios

| # | Criterio de HU-10 | Cubre | Cómo se prueba | Estado |
|---|---|---|---|---|
| 1 | Un administrador solo gestiona usuarios de las organizaciones donde tiene permisos administrativos | FE+BE | Simulado: con `admin@demo.test` cambia de organización y comprueba que la lista de usuarios cambia (al arrancar: organización A, 5 personas; B, 2). El frontend no envía ningún id de organización (revisar pestaña Red). **BE:** que `/api/organizacion/*` filtre por la organización de la sesión y devuelva 404 para ids ajenos. | FE listo · BE pendiente |
| 2 | Puede **crear** usuarios | FE+BE | `usuarios.html` → "Nuevo usuario": validación (correo, nombres, clave ≥ 10 con letra y número, al menos un rol), crea y aparece en la lista. Errores del servidor (correo repetido, datos inválidos) se ven bajo el campo. | FE listo · BE pendiente |
| 3 | Puede **desactivar** usuarios (y reactivarlos) | FE+BE | Botón "Desactivar" con confirmación que explica que se cierran sus sesiones; "Reactivar" con confirmación. | FE listo · BE pendiente |
| 4 | Puede **asignar los roles disponibles** | FE+BE | "Roles" en cada fila: solo se ofrecen los `asignable`. | FE listo · BE pendiente |
| 5 | Sin otorgarse privilegios superiores a los suyos | BE (FE muestra el error) | Solo se ofrecen roles `asignable`. Prueba de servidor: asignar un rol de CSS devuelve `403 PRIVILEGIO_SUPERIOR` y el diálogo muestra el mensaje (el simulado lo implementa; se prueba con una llamada directa porque la interfaz no lo ofrece). | FE listo · BE pendiente |
| 6 | Sin dejar a la organización sin un administrador activo | FE+BE | La interfaz bloquea desactivarse a uno mismo, quitarse el rol de administrador y tocar al único administrador activo. Si el servidor responde `409 ULTIMO_ADMINISTRADOR` (lista desactualizada, dos pestañas) el mensaje se ve en el diálogo/aviso. **BE:** debe aplicar la regla aunque el cliente la omita. | FE listo · BE pendiente |
| 7 | Un usuario sin permisos administrativos recibe **403** | FE+BE | `elaborador@demo.test` no ve "Usuarios" en el menú; al abrir `usuarios.html` ve "No tienes permiso para gestionar usuarios" (sin llamar a la API). **BE:** `403 SIN_PERMISO` en todas las rutas; el frontend lo muestra si llega. | FE listo · BE pendiente |
| 8 | Quien tiene varias organizaciones **elige la activa** | FE+BE | Menú de usuario → "Organización activa" (solo con más de una). Al cambiar se recarga y el encabezado muestra la nueva. Con una sola organización no aparece. | FE listo · BE pendiente (ruta y migración de sesión) |
| 9 | Las consultas usan la organización activa **de la sesión**, no un id del frontend | BE (FE cumple su parte) | El frontend no envía `organizacionId` en consultas. **BE:** `obtenerSesion` debe devolver la organización activa guardada, no la primera membresía. Prueba: cambiar de organización y comprobar que `/api/planillas` lista otras planillas. | FE listo · BE pendiente |
| 10 | Desactivar impide **nuevos inicios de sesión** y **revoca sus sesiones** | BE (FE informa) | Login de `inactivo@demo.test` → mensaje "Tu usuario está desactivado…". Sesiones: tras desactivar, la persona recibe 401 en su siguiente acción. **BE:** `usuarios/usuario_organizacion` inactivos no inician sesión y se revocan `sesiones`. | FE listo · BE pendiente |
| 11 | Los cambios de roles y operaciones administrativas **quedan en la bitácora** | BE | El frontend **no** muestra bitácora administrativa este sprint (no hay ruta). **BE:** decidir tabla/evento (ver contrato §6, punto 2). | BE pendiente · sin pantalla |

## Mensajes del Sprint 8 (frontend, PB-17)

| Situación | Resultado esperado | Cubre |
|---|---|---|
| 5 fallos de login seguidos con el mismo correo | Al 6.º intento: "Acceso bloqueado temporalmente" con cuenta regresiva y botón deshabilitado (simulado). Con el backend actual (sin tiempo): "Espera unos minutos (hasta 15)". | FE (+BE para `reintentarEnSegundos`) |
| Usuario desactivado / sin organización | Mensaje propio por código 403 | FE+BE |
| 403 en cualquier acción | Aviso con el mensaje del servidor | FE |
| Carga de planilla | Aviso de privacidad (Gemini) visible en la columna lateral | FE · texto provisional hasta el documento de Seguridad |

## Fuera de alcance (no se valida)

Recuperación de contraseña por correo, permisos personalizables, crear organizaciones, invitaciones externas.

## Pendiente de decisión

Ver `CONTRATO-API-FRONTEND-S8.md` §6. Las que más afectan a este documento: **clave temporal** (¿cambio obligatorio en el primer inicio?), **bitácora administrativa** y **organización activa en `sesiones`**.

## Apéndice · Verificado contra el backend real (hoy)

Con `http://localhost:3999`: todo lo del Sprint 7 funciona igual; sin selector de organización; sin enlace "Usuarios" para `carlos@tecnologiaistmena.com` (solo elaborador) ni para el auditor; `usuarios.html` muestra "No tienes permiso" al elaborador y, si se simula un administrador, "La gestión de usuarios estará disponible cuando Backend publique su API" (las rutas responden 404); 429 tras 5 fallos con el mensaje "Espera unos minutos".

## Apéndice · Carrera de sesión en `revision.html` (deuda del Sprint 7)

Se revisó cómo las páginas esperan `ValiaAuth.listo`. Causa probable corregida: si `crearMenuUsuario` (u otro paso de `auth.js` posterior a `/me`) lanzaba una excepción, el bloque `catch` resolvía `listo` con `null` y `revision.js` hacía `return` dejando la pantalla vacía y sin mensaje. Ahora cada paso de preparación de la interfaz está aislado (un fallo en el menú no bloquea las páginas) y `revision.js` muestra "No pudimos confirmar tu sesión…" si `listo` es `null`. **No se logró reproducir** la página vacía como auditor contra el backend real (cuatro intentos de login + navegación directa a `revision.html?id=…`); si el navegar antes de que termine el login responde 401 se llega a `login.html?motivo=sesion-expirada`, que es lo esperado.
