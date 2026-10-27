-- SOLO DESARROLLO: crea una segunda organización (Otra Empresa, S.A.) con el usuario
-- ana@otraempresa.com / Valia123! para probar que una organización no ve planillas de otra (IDOR).

-- VALIA - Datos de desarrollo
-- NO usar estas credenciales en producción.
-- Correo: ana@otraempresa.com
-- Password: Valia123!

BEGIN;

INSERT INTO valia.organizaciones
(tipo, razon_social, ruc, dv, numero_patronal, estado)
SELECT 'EMPRESA', 'Otra Empresa, S.A.', '999999999-9-2026', '45', 'PAT-000999', 'ACTIVA'
WHERE NOT EXISTS (
    SELECT 1 FROM valia.organizaciones WHERE ruc = '999999999-9-2026'
);

INSERT INTO valia.usuarios
(nombres, apellidos, email, password_hash, estado)
VALUES (
    'Ana', 'Rival', 'ana@otraempresa.com',
    crypt('Valia123!', gen_salt('bf', 10)),
    'ACTIVO'
)
ON CONFLICT (email) DO UPDATE SET
    nombres = EXCLUDED.nombres,
    apellidos = EXCLUDED.apellidos,
    password_hash = EXCLUDED.password_hash,
    estado = 'ACTIVO',
    updated_at = NOW();

INSERT INTO valia.usuario_organizacion
(usuario_id, organizacion_id, cargo, estado)
SELECT u.id, o.id, 'Analista de Planillas', 'ACTIVA'
FROM valia.usuarios u
JOIN valia.organizaciones o ON o.ruc = '999999999-9-2026'
WHERE LOWER(u.email) = LOWER('ana@otraempresa.com')
AND NOT EXISTS (
    SELECT 1
    FROM valia.usuario_organizacion uo
    WHERE uo.usuario_id = u.id AND uo.organizacion_id = o.id
);

INSERT INTO valia.usuario_organizacion_rol
(usuario_organizacion_id, rol_id)
SELECT uo.id, r.id
FROM valia.usuario_organizacion uo
JOIN valia.usuarios u ON u.id = uo.usuario_id
JOIN valia.organizaciones o ON o.id = uo.organizacion_id
JOIN valia.roles r ON r.codigo = 'ELABORADOR_EMPRESA'
WHERE LOWER(u.email) = LOWER('ana@otraempresa.com')
  AND o.ruc = '999999999-9-2026'
ON CONFLICT DO NOTHING;

COMMIT;
