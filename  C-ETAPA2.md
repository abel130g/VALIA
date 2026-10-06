# VALIA — Mejoras etapa 2

## Cambios principales

- PostgreSQL pasa a ser la fuente de verdad de las planillas.
- El dashboard lista desde PostgreSQL.
- El detalle/revisión lee desde PostgreSQL.
- Las correcciones actualizan `registros_planilla`, metadatos, resultado y estado en PostgreSQL.
- La eliminación se realiza en PostgreSQL.
- Se registran eventos como `CAMPO_CORREGIDO`, `PLANILLA_CORREGIDA` y `ARCHIVO_DESCARGADO`.
- Se agregó `GET /api/health/db` para comprobar la conexión con PostgreSQL.
- Se agregó `npm run db:test`.
- Se rediseñó el login siguiendo la identidad visual de VALIA.
- Se añadió mostrar/ocultar contraseña y mejor manejo visual de errores.

## Credencial local de desarrollo

Después de ejecutar `database/003_seed_dev.sql`:

- Correo: `carlos@tecnologiaistmena.com`
- Contraseña: `Valia123!`

El seed actualiza el hash del usuario de desarrollo si el correo ya existía con un hash temporal.

## Pruebas rápidas

### PostgreSQL desde terminal

```bash
npm run db:test
```

### API

```text
GET http://localhost:3000/test
GET http://localhost:3000/api/health/db
```

### Login

```text
POST http://localhost:3000/api/auth/login
Content-Type: application/json

{
  "email": "carlos@tecnologiaistmena.com",
  "password": "Valia123!"
}
```

El login devuelve una cookie `valia_sid`. En Postman debe mantenerse la cookie para probar rutas protegidas.

### DBeaver

```sql
SELECT id, nombres, apellidos, email, estado, ultimo_acceso
FROM valia.usuarios;

SELECT id, usuario_id, fecha_creacion, fecha_expiracion, fecha_revocacion
FROM valia.sesiones
ORDER BY fecha_creacion DESC;

SELECT id, nombre_archivo_original, estado_id, fecha_carga
FROM valia.planillas
ORDER BY fecha_carga DESC;
```

## Nota

`src/service/almacen.ts` se conserva por compatibilidad de tipos y pruebas heredadas, pero el servidor ya no usa los JSON de `uploads/` para listar, consultar, editar ni eliminar planillas.
