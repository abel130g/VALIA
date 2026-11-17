import type { PoolClient } from "pg";
import { pool } from "../db/pool";

/** Quién hace la acción y desde dónde: se copia a cada evento de usuario. */
export interface DatosActor {
  ip?: string;
  userAgent?: string;
  rolSnapshot?: string;
}

/**
 * Inserta un evento en la bitácora (solo inserción: la base rechaza UPDATE y DELETE).
 * Si se pasa `cliente`, el INSERT va dentro de la transacción de quien llama:
 * el evento se guarda o se revierte junto con la operación que registra.
 */
export async function guardarEvento(
  params: {
    planillaId: string;
    usuarioOrganizacionId?: string;
    organizacionId?: string;
    tipoEvento: string;
    descripcion?: string;
    metadata?: unknown;
    ip?: string;
    userAgent?: string;
    rolSnapshot?: string;
  },
  cliente?: PoolClient
): Promise<void> {
  await (cliente ?? pool).query(
    `INSERT INTO valia.eventos_planilla
       (planilla_id, usuario_organizacion_id, organizacion_id, rol_snapshot, tipo_actor,
        tipo_evento, descripcion, ip, user_agent, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      params.planillaId,
      params.usuarioOrganizacionId ?? null,
      params.organizacionId ?? null,
      // Columnas VARCHAR(100) y VARCHAR(45): se recortan para no romper el INSERT.
      params.rolSnapshot?.slice(0, 100) || null,
      params.usuarioOrganizacionId ? "USUARIO" : "SISTEMA",
      params.tipoEvento,
      params.descripcion ?? null,
      params.ip?.slice(0, 45) || null,
      params.userAgent || null,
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