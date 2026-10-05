import { pool } from "../db/pool";

export interface NuevaPlanilla {
  id?: string;
  organizacionId: string;
  usuarioOrganizacionId: string;
  nombreArchivo: string;
  formato: string;
  tamanoBytes?: number;
  hashOriginal?: string;
  rutaArchivo?: string;
  periodoMes?: number;
  periodoAnio?: number;
}

export interface NuevoRegistro {
  numeroFila?: number;
  tipoDocumento?: string;
  numeroDocumento?: string;
  nombreCompleto?: string;
  datosExtraidos?: unknown;
  datosNormalizados?: unknown;
  estadoValidacion?: string;
}

export async function crearPlanilla(p: NuevaPlanilla): Promise<string> {
  const r = await pool.query(
    `INSERT INTO valia.planillas
       (organizacion_id, cargada_por_usuario_organizacion_id, estado_id,
        nombre_archivo_original, formato, tamano_bytes, hash_original,
        ruta_archivo, periodo_mes, periodo_anio)
     VALUES ($1, $2,
        (SELECT id FROM valia.estados_planilla WHERE codigo = 'RECIBIDA'),
        $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      p.organizacionId, p.usuarioOrganizacionId, p.nombreArchivo, p.formato,
      p.tamanoBytes ?? null, p.hashOriginal ?? null, p.rutaArchivo ?? null,
      p.periodoMes ?? null, p.periodoAnio ?? null,
    ]
  );
  return r.rows[0].id;
}

export async function guardarRegistros(
  planillaId: string,
  registros: NuevoRegistro[]
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const r of registros) {
      await client.query(
        `INSERT INTO valia.registros_planilla
           (planilla_id, numero_fila, tipo_documento, numero_documento,
            nombre_completo, datos_extraidos, datos_normalizados, estado_validacion)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          planillaId,
          r.numeroFila ?? null,
          r.tipoDocumento ?? null,
          r.numeroDocumento ?? null,
          r.nombreCompleto ?? null,
          r.datosExtraidos === undefined ? null : JSON.stringify(r.datosExtraidos),
          r.datosNormalizados === undefined ? null : JSON.stringify(r.datosNormalizados),
          r.estadoValidacion ?? "PENDIENTE",
        ]
      );
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

export async function cambiarEstado(
  planillaId: string,
  codigoNuevo: string,
  usuarioOrganizacionId?: string
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const actual = await client.query(
      "SELECT estado_id FROM valia.planillas WHERE id = $1 FOR UPDATE",
      [planillaId]
    );
    if (actual.rowCount === 0) throw new Error("Planilla no encontrada");

    const nuevo = await client.query(
      "SELECT id FROM valia.estados_planilla WHERE codigo = $1",
      [codigoNuevo]
    );
    if (nuevo.rowCount === 0) throw new Error(`Estado desconocido: ${codigoNuevo}`);

    await client.query(
      "UPDATE valia.planillas SET estado_id = $2, fecha_actualizacion = NOW() WHERE id = $1",
      [planillaId, nuevo.rows[0].id]
    );
    await client.query(
      `INSERT INTO valia.eventos_planilla
         (planilla_id, usuario_organizacion_id, tipo_actor, tipo_evento,
          estado_anterior_id, estado_nuevo_id)
       VALUES ($1, $2, $3, 'CAMBIO_ESTADO', $4, $5)`,
      [
        planillaId,
        usuarioOrganizacionId ?? null,
        usuarioOrganizacionId ? "USUARIO" : "SISTEMA",
        actual.rows[0].estado_id,
        nuevo.rows[0].id,
      ]
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

export async function listarPlanillas(organizacionId: string) {
  const r = await pool.query(
    `SELECT p.id, p.nombre_archivo_original, p.formato, p.fecha_carga,
            e.codigo AS estado,
            (SELECT COUNT(*) FROM valia.registros_planilla rp
              WHERE rp.planilla_id = p.id) AS total_registros
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
      WHERE p.organizacion_id = $1
      ORDER BY p.fecha_carga DESC`,
    [organizacionId]
  );
  return r.rows;
}

export async function obtenerPlanilla(id: string) {
  const p = await pool.query(
    `SELECT p.*, e.codigo AS estado
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
      WHERE p.id = $1`,
    [id]
  );
  if (p.rowCount === 0) return null;
  const regs = await pool.query(
    "SELECT * FROM valia.registros_planilla WHERE planilla_id = $1 ORDER BY numero_fila",
    [id]
  );
  return { ...p.rows[0], registros: regs.rows };
}
export async function actualizarRegistro(
  planillaId: string,
  numeroFila: number,
  r: NuevoRegistro
): Promise<void> {
  await pool.query(
    `UPDATE valia.registros_planilla
        SET tipo_documento = $3, numero_documento = $4, nombre_completo = $5,
            datos_normalizados = $6, estado_validacion = $7, updated_at = NOW()
      WHERE planilla_id = $1 AND numero_fila = $2`,
    [
      planillaId,
      numeroFila,
      r.tipoDocumento ?? null,
      r.numeroDocumento ?? null,
      r.nombreCompleto ?? null,
      r.datosNormalizados === undefined ? null : JSON.stringify(r.datosNormalizados),
      r.estadoValidacion ?? "PENDIENTE",
    ]
  );
}
export async function guardarPlanillaCompleta(
  p: NuevaPlanilla,
  registros: NuevoRegistro[],
  codigoEstadoFinal: string
): Promise<string> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const ins = await client.query(
      `INSERT INTO valia.planillas
         (id, organizacion_id, cargada_por_usuario_organizacion_id, estado_id,
          nombre_archivo_original, formato, tamano_bytes, hash_original,
          ruta_archivo, periodo_mes, periodo_anio)
       VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3,
          (SELECT id FROM valia.estados_planilla WHERE codigo = 'RECIBIDA'),
          $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, estado_id`,
      [
        p.id ?? null, p.organizacionId, p.usuarioOrganizacionId,
        p.nombreArchivo, p.formato, p.tamanoBytes ?? null, p.hashOriginal ?? null,
        p.rutaArchivo ?? null, p.periodoMes ?? null, p.periodoAnio ?? null,
      ]
    );
    const id: string = ins.rows[0].id;
    const estadoInicial: number = ins.rows[0].estado_id;

    for (const r of registros) {
      await client.query(
        `INSERT INTO valia.registros_planilla
           (planilla_id, numero_fila, tipo_documento, numero_documento,
            nombre_completo, datos_extraidos, datos_normalizados, estado_validacion)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          r.numeroFila ?? null,
          r.tipoDocumento ?? null,
          r.numeroDocumento ?? null,
          r.nombreCompleto ?? null,
          r.datosExtraidos === undefined ? null : JSON.stringify(r.datosExtraidos),
          r.datosNormalizados === undefined ? null : JSON.stringify(r.datosNormalizados),
          r.estadoValidacion ?? "PENDIENTE",
        ]
      );
    }

    const fin = await client.query(
      "SELECT id FROM valia.estados_planilla WHERE codigo = $1",
      [codigoEstadoFinal]
    );
    if (fin.rowCount === 0) throw new Error(`Estado desconocido: ${codigoEstadoFinal}`);

    await client.query(
      "UPDATE valia.planillas SET estado_id = $2, fecha_actualizacion = NOW() WHERE id = $1",
      [id, fin.rows[0].id]
    );
    await client.query(
      `INSERT INTO valia.eventos_planilla
         (planilla_id, usuario_organizacion_id, tipo_actor, tipo_evento,
          estado_anterior_id, estado_nuevo_id)
       VALUES ($1, $2, 'USUARIO', 'CAMBIO_ESTADO', $3, $4)`,
      [id, p.usuarioOrganizacionId, estadoInicial, fin.rows[0].id]
    );

    await client.query("COMMIT");
    return id;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

export async function eliminarPlanillaBd(id: string): Promise<void> {
  await pool.query("DELETE FROM valia.planillas WHERE id = $1", [id]);
}