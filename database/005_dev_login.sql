-- VALIA - Restablecer credencial local de desarrollo
-- SOLO DESARROLLO. No ejecutar en producción.
--
-- Usuario: carlos@tecnologiaistmena.com
-- Password: Valia123!
--
-- Este script es útil si la base se creó antes del seed actual y el usuario
-- Carlos conserva un password_hash temporal como HASH_TEMPORAL_PRUEBA.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

UPDATE valia.usuarios
SET password_hash = crypt('Valia123!', gen_salt('bf', 10)),
    estado = 'ACTIVO',
    updated_at = NOW()
WHERE LOWER(email) = LOWER('carlos@tecnologiaistmena.com');

SELECT id, nombres, apellidos, email, estado, ultimo_acceso
FROM valia.usuarios
WHERE LOWER(email) = LOWER('carlos@tecnologiaistmena.com');
