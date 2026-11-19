# Base de datos de VALIA

Migraciones SQL del esquema `valia` en PostgreSQL. La instalación completa del proyecto está en el [README de la raíz](../README.md).

## Migraciones

| Script | Qué hace | Se aplica en |
|--------|----------|--------------|
| `001_schema.sql` | Esquema `valia`, tablas, índices y restricciones | Siempre |
| `002_catalogos.sql` | Estados de planilla y roles (se puede ejecutar más de una vez) | Siempre |
| `003_seed_dev.sql` | Organización, usuario y credencial de prueba | Solo desarrollo y CI |
| `004_queries_dev.sql` | Consultas de comprobación | Opcional, manual |
| `005_dev_login.sql` | Restablece el hash de la credencial local de desarrollo | Opcional, solo desarrollo |
| `006_integridad.sql` | Estado de integridad y fecha de verificación en `planillas` | Siempre |
| `007_trazabilidad.sql` | Estructuras de auditoría y eventos de planilla | Siempre |
| `008_seguridad_bitacora.sql` | Deja a `valia_app` solo con SELECT e INSERT sobre `eventos_planilla` | Siempre |
| `009_bitacora_integra.sql` | Quita la clave foránea de `eventos_planilla` hacia `planillas` (los eventos sobreviven al borrado) y el trigger rechaza UPDATE y DELETE | Siempre |
| `010_seguridad_usuarios.sql` | `sesiones.organizacion_activa_id` (PB-17), tabla `intentos_login` (PB-13) y tabla `eventos_sospechosos` de solo inserción para `valia_app` | Siempre |

Orden de ejecución, el mismo que usa `.gitlab-ci.yml`: `001`, `002`, `003` (solo desarrollo), `006`, `007`, `008`, `009`, `010`.

## Reglas

- El rol `valia_app` (sin privilegios de administrador) debe existir **antes** de ejecutar `007` y `008`.
- Las migraciones las ejecuta un administrador. La `008`, la `009` y la `010` exigen que sea una cuenta distinta de `valia_app`.
- No vuelvas a ejecutar la `007` después de la `009`: restauraría el borrado en cascada de los eventos.
- Toda consulta usa el prefijo del esquema: `valia.<tabla>`.
- No modifiques una migración ya compartida. Para cambiar el esquema, crea la siguiente (`011_...`) y agrégala al orden del CI.
- `003_seed_dev.sql` y `005_dev_login.sql` contienen una credencial conocida. Nunca se aplican fuera de desarrollo.

## Tablas

| Tabla | Contenido |
|-------|-----------|
| `planillas` | Una por archivo cargado, con su estado, su organización y su estado de integridad |
| `registros_planilla` | Una fila por empleado (`datos_normalizados` en JSON) |
| `datos_patronales_reportados` | Datos de la empresa que reporta el archivo |
| `resultado_planilla` | Resumen de cada versión procesada |
| `eventos_planilla` | Bitácora de acciones sobre las planillas (la aplicación solo puede leer e insertar) |
| `estados_planilla` | Catálogo de estados |
| `usuarios`, `organizaciones`, `usuario_organizacion`, `usuario_organizacion_rol`, `roles`, `sesiones` | Autenticación, organizaciones y roles |

## Bitácora íntegra (desde la `009`)

`eventos_planilla.planilla_id` es una referencia histórica sin clave foránea: al eliminar una planilla sus eventos se conservan y el backend añade `PLANILLA_ELIMINADA` en la misma transacción. El trigger `trigger_proteger_eventos` rechaza UPDATE y DELETE sobre la tabla, también cuando los ejecuta un administrador, mientras el trigger esté activo.

Límites conocidos:
- Sin clave foránea, la base no impide insertar un evento con un `planilla_id` inexistente; lo controla el backend.
- El trigger es por fila: no cubre `TRUNCATE` hecho por un administrador (`valia_app` no tiene ese privilegio).
- El dueño de la tabla (el administrador) puede desactivar o borrar el trigger; `valia_app` no, porque no es dueño.
- Las claves hacia `usuario_organizacion` y `organizaciones` siguen: no se puede borrar un usuario de organización ni una organización que tenga eventos.

## Seguridad de usuarios (desde la `010`)

- `sesiones.organizacion_activa_id` (nullable, FK a `organizaciones`, `ON DELETE SET NULL`): la organización activa vive en la sesión, no en lo que envíe el frontend.
- `intentos_login` (`clave`, `contador`, `inicio_ventana`, `bloqueado_hasta`, `actualizado`): límite de intentos persistente; `valia_app` tiene SELECT, INSERT, UPDATE y DELETE.
- `eventos_sospechosos` (`tipo`, `ip`, `user_agent`, `usuario_id`, `organizacion_id`, `metadata`, `fecha`): `valia_app` solo SELECT e INSERT; el trigger `trigger_proteger_eventos_sospechosos` rechaza UPDATE y DELETE. `usuario_id` y `organizacion_id` son referencias históricas sin clave foránea.
