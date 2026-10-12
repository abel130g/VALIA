-- VALIA - Consultas útiles de desarrollo

-- Usuario + organización + rol
SELECT
    u.id AS usuario_id,
    u.email,
    u.nombres,
    u.apellidos,
    o.id AS organizacion_id,
    o.razon_social,
    uo.id AS usuario_organizacion_id,
    r.codigo AS rol
FROM valia.usuarios u
JOIN valia.usuario_organizacion uo ON uo.usuario_id = u.id
JOIN valia.organizaciones o ON o.id = uo.organizacion_id
LEFT JOIN valia.usuario_organizacion_rol uor ON uor.usuario_organizacion_id = uo.id
LEFT JOIN valia.roles r ON r.id = uor.rol_id
ORDER BY u.email, r.codigo;

-- Planillas por organización
SELECT
    p.id,
    p.nombre_archivo_original,
    o.razon_social,
    ep.codigo AS estado,
    p.periodo_mes,
    p.periodo_anio,
    p.fecha_carga
FROM valia.planillas p
JOIN valia.organizaciones o ON o.id = p.organizacion_id
JOIN valia.estados_planilla ep ON ep.id = p.estado_id
ORDER BY p.fecha_carga DESC;

-- Registros extraídos
SELECT
    rp.planilla_id,
    rp.numero_fila,
    rp.numero_documento,
    rp.nombre_completo,
    rp.estado_validacion,
    rp.datos_normalizados
FROM valia.registros_planilla rp
ORDER BY rp.planilla_id, rp.numero_fila;

-- Historial de eventos
SELECT
    ev.planilla_id,
    ev.tipo_actor,
    ev.tipo_evento,
    ea.codigo AS estado_anterior,
    en.codigo AS estado_nuevo,
    ev.descripcion,
    ev.fecha_evento
FROM valia.eventos_planilla ev
LEFT JOIN valia.estados_planilla ea ON ea.id = ev.estado_anterior_id
LEFT JOIN valia.estados_planilla en ON en.id = ev.estado_nuevo_id
ORDER BY ev.fecha_evento DESC;

-- Sesiones activas (no expone hashes)
SELECT
    s.id,
    u.email,
    s.ip,
    s.fecha_creacion,
    s.fecha_expiracion
FROM valia.sesiones s
JOIN valia.usuarios u ON u.id = s.usuario_id
WHERE s.fecha_revocacion IS NULL
  AND s.fecha_expiracion > NOW()
ORDER BY s.fecha_creacion DESC;
