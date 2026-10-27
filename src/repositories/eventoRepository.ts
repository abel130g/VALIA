import { pool } from "../db/pool";

export async function guardarEvento(params: {
  planillaId: string;
  usuarioOrganizacionId?: string;
  organizacionId?: string;
  tipoEvento: string;
  descripcion?: string;
  metadata?: unknown;
}): Promise<void> {
  await pool.query(
    `INSERT INTO valia.eventos_planilla
       (planilla_id, usuario_organizacion_id, organizacion_id, tipo_actor,
        tipo_evento, descripcion, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      params.planillaId,
      params.usuarioOrganizacionId ?? null,
      params.organizacionId ?? null,
      params.usuarioOrganizacionId ? "USUARIO" : "SISTEMA",
      params.tipoEvento,
      params.descripcion ?? null,
      params.metadata === undefined ? null : JSON.stringify(params.metadata),
    ]
  );
}

export async function listarEventos(planillaId: string, organizacionId: string) {
  const r = await pool.query(
    `SELECT e.id, e.tipo_evento, e.descripcion, e.fecha_evento, e.tipo_actor, e.metadata,
            u.nombres AS usuario_nombres, u.apellidos AS usuario_apellidos
       FROM valia.eventos_planilla e
       LEFT JOIN valia.usuario_organizacion uo ON uo.id = e.usuario_organizacion_id
       LEFT JOIN valia.usuarios u ON u.id = uo.usuario_id
      WHERE e.planilla_id = $1 AND e.organizacion_id = $2
      ORDER BY e.fecha_evento DESC`,
    [planillaId, organizacionId]
  );
  return r.rows;
}