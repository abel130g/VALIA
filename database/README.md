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

Orden de ejecución, el mismo que usa `.gitlab-ci.yml`: `001`, `002`, `003` (solo desarrollo), `006`, `007`, `008`.

## Reglas

- El rol `valia_app` (sin privilegios de administrador) debe existir **antes** de ejecutar `007` y `008`.
- Las migraciones las ejecuta un administrador. La `008` exige que sea una cuenta distinta de `valia_app`.
- Toda consulta usa el prefijo del esquema: `valia.<tabla>`.
- No modifiques una migración ya compartida. Para cambiar el esquema, crea la siguiente (`009_...`) y agrégala al orden del CI.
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

## Riesgo conocido

La clave foránea de `eventos_planilla` hacia `planillas` usa `ON DELETE CASCADE`: al eliminar una planilla se eliminan también sus eventos. Por eso no debe afirmarse inmutabilidad histórica absoluta de la bitácora.
