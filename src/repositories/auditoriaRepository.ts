// PB-11: consultas del auditor de la CSS.
// Transversales (sin filtro obligatorio de organización) y de solo lectura:
// ninguna función de este archivo escribe en la base. La única escritura posible
// es la reverificación de integridad del detalle (actor SISTEMA), que hace
// integridadService, no este repositorio.
import { pool } from "../db/pool";
import { armarIntegridad } from "../service/integridadService";
import { estadoAplicacion, periodoDesdeColumnas } from "./planillaAppRepository";

/** Estados de la app → códigos del catálogo (RECIBIDA y PENDIENTE se muestran como "pendiente"). */
export const CODIGOS_POR_ESTADO: Record<string, string[]> = {
  pendiente: ["RECIBIDA", "PENDIENTE"],
  corregida: ["CORREGIDA"],
  rechazada: ["RECHAZADA"],
  completada: ["COMPLETADA"],
};

/** SIN_VERIFICAR = planillas sin estado de integridad guardado (columna NULL). */
export const ESTADOS_INTEGRIDAD = ["VERIFICADA", "ALTERADA", "SIN_VERIFICAR"];

export interface FiltrosPlanillas {
  organizacionId?: string;
  estado?: string; // clave de CODIGOS_POR_ESTADO
  integridad?: string; // uno de ESTADOS_INTEGRIDAD
  desde?: string; // YYYY-MM-DD, incluido
  hasta?: string; // YYYY-MM-DD, incluido (todo el día)
}

export interface FiltrosEventos {
  organizacionId?: string;
  tipoEvento?: string;
  desde?: string;
  hasta?: string;
  limite: number;
}

/** Los días de los filtros son días de Panamá (la sesión de PostgreSQL puede estar en UTC). */
const ZONA = "America/Panama";

/**
 * Agrega a `condiciones` y `valores` el rango de fechas sobre `columna` (TIMESTAMPTZ).
 * `hasta` incluye el día completo: se compara con < (hasta + 1 día).
 */
function rangoFechas(
  columna: string,
  desde: string | undefined,
  hasta: string | undefined,
  condiciones: string[],
  valores: unknown[]
) {
  const local = `(${columna} AT TIME ZONE '${ZONA}')`;
  if (desde) {
    valores.push(desde);
    condiciones.push(`${local} >= $${valores.length}::date`);
  }
  if (hasta) {
    valores.push(hasta);
    condiciones.push(`${local} < $${valores.length}::date + 1`);
  }
}

/**
 * Listado transversal de planillas. Lee el último estado de integridad guardado
 * (sin reverificar: listar no escribe nada). Sin datos de trabajadores: solo totales.
 */
export async function listarPlanillasAuditoria(f: FiltrosPlanillas) {
  const condiciones: string[] = [];
  const valores: unknown[] = [];

  if (f.organizacionId) {
    valores.push(f.organizacionId);
    condiciones.push(`p.organizacion_id = $${valores.length}`);
  }
  if (f.estado) {
    valores.push(CODIGOS_POR_ESTADO[f.estado]);
    condiciones.push(`e.codigo = ANY($${valores.length})`);
  }
  if (f.integridad === "SIN_VERIFICAR") {
    condiciones.push("p.estado_integridad IS NULL");
  } else if (f.integridad) {
    valores.push(f.integridad);
    condiciones.push(`p.estado_integridad = $${valores.length}`);
  }
  rangoFechas("p.fecha_carga", f.desde, f.hasta, condiciones, valores);

  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  // Los totales se calculan en SQL para no sacar de la base el JSON de errores
  // (que puede llevar valores de los trabajadores).
  const r = await pool.query(
    `SELECT p.id, p.organizacion_id, o.razon_social, o.ruc,
            p.nombre_archivo_original, p.formato, p.fecha_carga,
            p.periodo_mes, p.periodo_anio, dpr.periodo_reportado,
            p.estado_integridad, p.fecha_verificacion,
            e.codigo AS estado,
            (SELECT COUNT(*)::int FROM valia.registros_planilla rp
              WHERE rp.planilla_id = p.id) AS total_registros,
            CASE WHEN jsonb_typeof(dpr.datos_adicionales->'errores') = 'array'
                 THEN jsonb_array_length(dpr.datos_adicionales->'errores') ELSE 0 END AS total_errores,
            COALESCE((dpr.datos_adicionales->>'totalAnomalias')::int, 0) AS total_anomalias
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
       JOIN valia.organizaciones o ON o.id = p.organizacion_id
       LEFT JOIN valia.datos_patronales_reportados dpr ON dpr.planilla_id = p.id
       ${where}
      ORDER BY p.fecha_carga DESC`,
    valores
  );

  return r.rows.map((row) => ({
    id: row.id,
    organizacionId: row.organizacion_id,
    organizacion: row.razon_social,
    ruc: row.ruc,
    periodo: row.periodo_reportado || periodoDesdeColumnas(row.periodo_mes, row.periodo_anio),
    nombreArchivo: row.nombre_archivo_original,
    formato: row.formato,
    fechaCarga: new Date(row.fecha_carga).toISOString(),
    estado: estadoAplicacion(row.estado),
    totalEmpleados: Number(row.total_registros ?? 0),
    totalErrores: Number(row.total_errores ?? 0),
    totalAnomalias: Number(row.total_anomalias ?? 0),
    integridad: armarIntegridad(row.estado_integridad, row.fecha_verificacion) ?? null,
  }));
}

/**
 * Detalle de una planilla de cualquier organización, con los errores de procesamiento.
 * Sin empleados; de cada error se devuelven fila, campo y mensaje, no el valor.
 * La integridad la añade la ruta (reverifica con actor SISTEMA).
 */
export async function obtenerPlanillaAuditoria(id: string) {
  const r = await pool.query(
    `SELECT p.id, p.organizacion_id, o.razon_social, o.ruc,
            p.nombre_archivo_original, p.formato, p.tamano_bytes, p.fecha_carga,
            p.fecha_actualizacion, p.periodo_mes, p.periodo_anio, dpr.periodo_reportado,
            e.codigo AS estado, dpr.datos_adicionales,
            u.nombres AS subido_por_nombres, u.apellidos AS subido_por_apellidos,
            (SELECT COUNT(*)::int FROM valia.registros_planilla rp
              WHERE rp.planilla_id = p.id) AS total_registros,
            rp.registros_validos, rp.registros_con_error, rp.total_advertencias
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
       JOIN valia.organizaciones o ON o.id = p.organizacion_id
       LEFT JOIN valia.datos_patronales_reportados dpr ON dpr.planilla_id = p.id
       LEFT JOIN valia.usuario_organizacion uo ON uo.id = p.cargada_por_usuario_organizacion_id
       LEFT JOIN valia.usuarios u ON u.id = uo.usuario_id
       LEFT JOIN LATERAL (
         SELECT registros_validos, registros_con_error, total_advertencias
           FROM valia.resultado_planilla
          WHERE planilla_id = p.id
          ORDER BY numero_version DESC
          LIMIT 1
       ) rp ON TRUE
      WHERE p.id = $1`,
    [id]
  );
  if ((r.rowCount ?? 0) === 0) return null;
  const row = r.rows[0];

  const meta = row.datos_adicionales && typeof row.datos_adicionales === "object"
    ? row.datos_adicionales
    : {};
  const errores = (Array.isArray(meta.errores) ? meta.errores : []).map((e: any) => ({
    fila: e?.fila ?? null,
    campo: e?.campo ?? null,
    mensaje: e?.mensaje ?? null,
  }));
  const subidoPor = `${row.subido_por_nombres || ""} ${row.subido_por_apellidos || ""}`.trim();

  return {
    id: row.id,
    organizacionId: row.organizacion_id,
    organizacion: row.razon_social,
    ruc: row.ruc,
    periodo: row.periodo_reportado || periodoDesdeColumnas(row.periodo_mes, row.periodo_anio),
    nombreArchivo: row.nombre_archivo_original,
    formato: row.formato,
    tamanoBytes: row.tamano_bytes === null ? null : Number(row.tamano_bytes),
    fechaCarga: new Date(row.fecha_carga).toISOString(),
    fechaActualizacion: new Date(row.fecha_actualizacion).toISOString(),
    estado: estadoAplicacion(row.estado),
    subidoPor: subidoPor || "Usuario del sistema",
    totalEmpleados: Number(row.total_registros ?? 0),
    registrosValidos: row.registros_validos ?? null,
    registrosConError: row.registros_con_error ?? null,
    totalErrores: errores.length,
    totalAnomalias: Number(meta.totalAnomalias ?? 0),
    errores,
  };
}

/** ¿Existe todavía la planilla? (sirve para devolver 404 o datos históricos). */
export async function existePlanilla(id: string): Promise<boolean> {
  const r = await pool.query("SELECT 1 FROM valia.planillas WHERE id = $1", [id]);
  return (r.rowCount ?? 0) > 0;
}

// Columnas comunes a las dos consultas de eventos.
// - La organización sale del evento o, si no la guardó (CAMBIO_ESTADO), de la planilla.
// - planilla_existe = false para eventos de planillas borradas (009 los conserva).
// - De CAMPO_CORREGIDO se quita "nuevoValor" (dato del trabajador): se ve qué campo
//   y qué fila cambiaron, no el valor (HU-11, pendiente de revisión de Seguridad).
const SELECT_EVENTOS = `
  SELECT e.id, e.planilla_id, (p.id IS NOT NULL) AS planilla_existe,
         COALESCE(e.organizacion_id, p.organizacion_id) AS organizacion_id,
         o.razon_social AS organizacion,
         e.tipo_evento, e.descripcion, e.fecha_evento, e.tipo_actor, e.rol_snapshot,
         e.ip, e.user_agent,
         ea.codigo AS estado_anterior, en.codigo AS estado_nuevo,
         e.metadata - 'nuevoValor' AS metadata,
         u.nombres AS usuario_nombres, u.apellidos AS usuario_apellidos
    FROM valia.eventos_planilla e
    LEFT JOIN valia.planillas p ON p.id = e.planilla_id
    LEFT JOIN valia.organizaciones o ON o.id = COALESCE(e.organizacion_id, p.organizacion_id)
    LEFT JOIN valia.estados_planilla ea ON ea.id = e.estado_anterior_id
    LEFT JOIN valia.estados_planilla en ON en.id = e.estado_nuevo_id
    LEFT JOIN valia.usuario_organizacion uo ON uo.id = e.usuario_organizacion_id
    LEFT JOIN valia.usuarios u ON u.id = uo.usuario_id`;

/** Eventos de una planilla, exista o no (los de una planilla borrada siguen en la bitácora). */
export async function listarEventosPlanillaAuditoria(planillaId: string) {
  const r = await pool.query(
    `${SELECT_EVENTOS}
      WHERE e.planilla_id = $1
      ORDER BY e.fecha_evento DESC, e.id`,
    [planillaId]
  );
  return r.rows;
}

/** Bitácora transversal: todas las organizaciones, con filtros y un límite. */
export async function listarEventosAuditoria(f: FiltrosEventos) {
  const condiciones: string[] = [];
  const valores: unknown[] = [];

  if (f.organizacionId) {
    valores.push(f.organizacionId);
    condiciones.push(`COALESCE(e.organizacion_id, p.organizacion_id) = $${valores.length}`);
  }
  if (f.tipoEvento) {
    valores.push(f.tipoEvento);
    condiciones.push(`e.tipo_evento = $${valores.length}`);
  }
  rangoFechas("e.fecha_evento", f.desde, f.hasta, condiciones, valores);

  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
  valores.push(f.limite);

  const r = await pool.query(
    `${SELECT_EVENTOS}
      ${where}
      ORDER BY e.fecha_evento DESC, e.id
      LIMIT $${valores.length}`,
    valores
  );
  return r.rows;
}

/** Organizaciones para el filtro, con cuántas planillas tiene cada una hoy. */
export async function listarOrganizacionesAuditoria() {
  const r = await pool.query(
    `SELECT o.id, o.tipo, o.razon_social, o.ruc, o.estado,
            (SELECT COUNT(*)::int FROM valia.planillas p
              WHERE p.organizacion_id = o.id) AS total_planillas
       FROM valia.organizaciones o
      ORDER BY o.razon_social`
  );
  return r.rows.map((row) => ({
    id: row.id,
    tipo: row.tipo,
    razonSocial: row.razon_social,
    ruc: row.ruc,
    estado: row.estado,
    totalPlanillas: Number(row.total_planillas ?? 0),
  }));
}
