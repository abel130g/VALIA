-- VALIA - Catálogos iniciales
-- Puede ejecutarse más de una vez sin duplicar registros.

INSERT INTO valia.roles
(codigo, nombre, sector_aplicable, descripcion)
VALUES
('ELABORADOR_EMPRESA', 'Elaborador de planillas', 'PRIVADO', 'Carga, consulta y corrige planillas de su organización.'),
('ADMIN_EMPRESA', 'Administrador de empresa', 'PRIVADO', 'Gestiona usuarios y planillas dentro de su organización.'),
('OPERADOR_CSS', 'Operador CSS', 'PUBLICO', 'Consulta y procesa información según los permisos asignados.'),
('AUDITOR_CSS', 'Auditor CSS', 'PUBLICO', 'Consulta trazabilidad, integridad y resultados de las planillas.'),
('ADMIN_SEGURIDAD_CSS', 'Administrador de seguridad CSS', 'PUBLICO', 'Gestiona seguridad, accesos y auditoría.')
ON CONFLICT (codigo) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    sector_aplicable = EXCLUDED.sector_aplicable,
    descripcion = EXCLUDED.descripcion;

INSERT INTO valia.estados_planilla
(codigo, nombre, descripcion, orden)
VALUES
('RECIBIDA', 'Recibida', 'La planilla fue recibida correctamente por VALIA.', 1),
('PENDIENTE', 'Pendiente', 'La planilla requiere revisión o corrección.', 2),
('CORREGIDA', 'Corregida', 'La planilla fue corregida por un usuario autorizado.', 3),
('RECHAZADA', 'Rechazada', 'La planilla no puede continuar con el procesamiento.', 4),
('COMPLETADA', 'Completada', 'La planilla completó satisfactoriamente el flujo de VALIA.', 5)
ON CONFLICT (codigo) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    descripcion = EXCLUDED.descripcion,
    orden = EXCLUDED.orden;
