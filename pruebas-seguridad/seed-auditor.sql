-- SOLO DESARROLLO Y PRUEBAS (PB-11): crea la organización «CSS - Auditoría (pruebas)» con el
-- usuario auditor@css-pruebas.test, rol AUDITOR_CSS, para probar las consultas de /api/auditoria.
-- El login exige una membresía activa: por eso el auditor pertenece a esta organización,
-- aunque sus consultas no se limitan a ella. Tiene una sola membresía a propósito
-- (obtenerSesion toma la primera).

-- VALIA - Datos de desarrollo
-- NO usar estas credenciales en producción.
-- Correo: auditor@css-pruebas.test
-- Password: Valia123!

-- Se ejecuta como valia_app (igual que seed-segunda-organizacion.sql en el CI).
-- Se puede repetir sin duplicar datos.

BEGIN;

INSERT INTO valia.organizaciones
(tipo, razon_social, ruc, dv, numero_patronal, estado)
SELECT 'CSS', 'CSS - Auditoría (pruebas)', 'CSS-AUDITORIA-PRUEBAS', NULL, NULL, 'ACTIVA'
WHERE NOT EXISTS (
    SELECT 1 FROM valia.organizaciones WHERE ruc = 'CSS-AUDITORIA-PRUEBAS'
);

INSERT INTO valia.usuarios
(nombres, apellidos, email, password_hash, estado)
VALUES (
    'Auditor', 'De Pruebas', 'auditor@css-pruebas.test',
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
SELECT u.id, o.id, 'Auditor de planillas', 'ACTIVA'
FROM valia.usuarios u
JOIN valia.organizaciones o ON o.ruc = 'CSS-AUDITORIA-PRUEBAS'
WHERE LOWER(u.email) = LOWER('auditor@css-pruebas.test')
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
JOIN valia.roles r ON r.codigo = 'AUDITOR_CSS'
WHERE LOWER(u.email) = LOWER('auditor@css-pruebas.test')
  AND o.ruc = 'CSS-AUDITORIA-PRUEBAS'
ON CONFLICT DO NOTHING;

COMMIT;
