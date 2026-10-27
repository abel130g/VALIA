import { pool } from "../db/pool";
import type { EstadoIntegridad } from "../service/huella";

export interface DatosIntegridad {
  hash_original: string | null;
  ruta_archivo: string | null;
  estado_integridad: string | null;
  organizacion_id: string;
}

export async function obtenerDatosIntegridad(
  planillaId: string,
  organizacionId: string
): Promise<DatosIntegridad | null> {
  const r = await pool.query(
    `SELECT hash_original, ruta_archivo, estado_integridad, organizacion_id
       FROM valia.planillas
      WHERE id = $1 AND organizacion_id = $2`,
    [planillaId, organizacionId]
  );
  return r.rows[0] ?? null;
}

export async function guardarEstadoIntegridad(
  planillaId: string,
  estado: EstadoIntegridad
): Promise<string> {
  const r = await pool.query(
    `UPDATE valia.planillas
        SET estado_integridad = $2, fecha_verificacion = NOW()
      WHERE id = $1
      RETURNING fecha_verificacion`,
    [planillaId, estado]
  );
  return new Date(r.rows[0].fecha_verificacion).toISOString();
}

export async function registrarEventoIntegridad(
  planillaId: string,
  organizacionId: string,
  estado: EstadoIntegridad,
  metadata: Record<string, unknown>
): Promise<void> {
  await pool.query(
    `INSERT INTO valia.eventos_planilla
       (planilla_id, organizacion_id, tipo_actor, tipo_evento, descripcion, metadata)
     VALUES ($1, $2, 'SISTEMA', $3, $4, $5)`,
    [
      planillaId,
      organizacionId,
      estado === "ALTERADA" ? "INTEGRIDAD_ALTERADA" : "INTEGRIDAD_VERIFICADA",
      estado === "ALTERADA"
        ? "La huella del archivo original no coincide con la registrada."
        : "La huella del archivo original coincide con la registrada.",
      JSON.stringify(metadata),
    ]
  );
}