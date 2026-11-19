import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import { guardarEvento, type DatosActor } from "./eventoRepository";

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
  /** Datos de quien carga: van en los eventos de la carga. */
  actor?: DatosActor;
}

export interface DatosPatronalesIniciales {
  razonSocialReportada?: string;
  rucReportado?: string;
  dvReportado?: string;
  numeroPatronalReportado?: string;
  periodoReportado?: string;
  datosAdicionales?: unknown;
}

export interface ResultadoInicial {
  totalRegistros: number;
  registrosValidos: number;
  registrosConError: number;
  totalAdvertencias?: number;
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
  usuarioOrganizacionId?: string,
  actor?: DatosActor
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
          estado_anterior_id, estado_nuevo_id, ip, user_agent, rol_snapshot)
       VALUES ($1, $2, $3, 'CAMBIO_ESTADO', $4, $5, $6, $7, $8)`,
      [
        planillaId,
        usuarioOrganizacionId ?? null,
        usuarioOrganizacionId ? "USUARIO" : "SISTEMA",
        actual.rows[0].estado_id,
        nuevo.rows[0].id,
        actor?.ip?.slice(0, 45) || null,
        actor?.userAgent || null,
        actor?.rolSnapshot?.slice(0, 100) || null,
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
/** Planilla anterior que la nueva sustituye (mismo archivo, aún no completada). */
export interface ReemplazoPlanilla {
  planillaId: string;
  /** Quién reemplaza; `reemplazadaPor` lo rellena esta función con el id nuevo. */
  datos: Omit<DatosBorrado, "motivo" | "reemplazadaPor">;
}

export interface ResultadoGuardado {
  id: string;
  /** Solo si se pidió reemplazo: si la anterior se borró o por qué se conservó. */
  anterior?: ResultadoEliminacion;
}

/**
 * Guarda la planilla con sus registros, datos patronales, resultado y eventos
 * en una sola transacción. Con `reemplazo`, en esa misma transacción borra la
 * planilla anterior y registra PLANILLA_REEMPLAZADA (nueva) y PLANILLA_ELIMINADA
 * (anterior): si algo falla, el ROLLBACK deja la anterior intacta.
 * Si la anterior no se puede borrar (ALTERADA o ya no existe), se
 * conserva y la nueva queda como carga normal.
 */
export async function guardarPlanillaCompleta(
  p: NuevaPlanilla,
  registros: NuevoRegistro[],
  codigoEstadoFinal: string,
  datosPatronales?: DatosPatronalesIniciales,
  resultado?: ResultadoInicial,
  reemplazo?: ReemplazoPlanilla
): Promise<ResultadoGuardado> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // La anterior se bloquea antes de insertar la nueva: si otra petición la
    // está reemplazando a la vez, esta espera a que termine y luego ya no la encuentra.
    const anterior = reemplazo
      ? await bloquearParaEliminar(client, reemplazo.planillaId, p.organizacionId, true)
      : undefined;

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

    if (datosPatronales) {
      await client.query(
        `INSERT INTO valia.datos_patronales_reportados
           (planilla_id, razon_social_reportada, ruc_reportado, dv_reportado,
            numero_patronal_reportado, periodo_reportado, datos_adicionales)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          datosPatronales.razonSocialReportada ?? null,
          datosPatronales.rucReportado ?? null,
          datosPatronales.dvReportado ?? null,
          datosPatronales.numeroPatronalReportado ?? null,
          datosPatronales.periodoReportado ?? null,
          datosPatronales.datosAdicionales === undefined
            ? null
            : JSON.stringify(datosPatronales.datosAdicionales),
        ]
      );
    }

    // Un solo evento de carga por acción: si esta carga reemplaza a la anterior,
    // el evento es PLANILLA_REEMPLAZADA (más abajo) y no se escribe PLANILLA_CARGADA.
    const reemplazaAhora = !!reemplazo && !!anterior && !("motivo" in anterior);
    if (!reemplazaAhora) {
      await client.query(
        `INSERT INTO valia.eventos_planilla
           (planilla_id, usuario_organizacion_id, organizacion_id,
            tipo_actor, tipo_evento, estado_nuevo_id, descripcion,
            ip, user_agent, rol_snapshot, metadata)
         VALUES ($1, $2, $3, 'USUARIO', 'PLANILLA_CARGADA', $4,
                 'Carga inicial de la planilla.', $5, $6, $7, $8)`,
        [
          id, p.usuarioOrganizacionId, p.organizacionId, estadoInicial,
          p.actor?.ip?.slice(0, 45) || null,
          p.actor?.userAgent || null,
          p.actor?.rolSnapshot?.slice(0, 100) || null,
          JSON.stringify({ nombreArchivo: p.nombreArchivo }),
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
    if (fin.rows[0].id !== estadoInicial) {
      await client.query(
        `INSERT INTO valia.eventos_planilla
           (planilla_id, usuario_organizacion_id, organizacion_id, tipo_actor, tipo_evento,
            estado_anterior_id, estado_nuevo_id, descripcion,
            ip, user_agent, rol_snapshot)
         VALUES ($1, $2, $3, 'USUARIO', 'CAMBIO_ESTADO', $4, $5,
                 'Estado actualizado tras el procesamiento inicial.', $6, $7, $8)`,
        [
          id, p.usuarioOrganizacionId, p.organizacionId, estadoInicial, fin.rows[0].id,
          p.actor?.ip?.slice(0, 45) || null,
          p.actor?.userAgent || null,
          p.actor?.rolSnapshot?.slice(0, 100) || null,
        ]
      );
    }

    if (resultado) {
      await client.query(
        `INSERT INTO valia.resultado_planilla
           (planilla_id, numero_version, total_registros, registros_validos,
            registros_con_error, total_advertencias, fecha_inicio, fecha_fin)
         VALUES ($1, 1, $2, $3, $4, $5, NOW(), NOW())`,
        [
          id,
          resultado.totalRegistros,
          resultado.registrosValidos,
          resultado.registrosConError,
          resultado.totalAdvertencias ?? 0,
        ]
      );
    }

    // Reemplazo: la nueva ya está insertada; ahora se borra la anterior.
    // Todo sigue dentro de la misma transacción.
    let resultadoAnterior: ResultadoEliminacion | undefined;
    if (reemplazo && anterior) {
      if ("motivo" in anterior) {
        resultadoAnterior = { eliminada: false, motivo: anterior.motivo };
      } else {
        await guardarEvento(
          {
            planillaId: id,
            usuarioOrganizacionId: p.usuarioOrganizacionId,
            organizacionId: p.organizacionId,
            tipoEvento: "PLANILLA_REEMPLAZADA",
            descripcion: "Se subió una nueva versión que reemplazó a la anterior.",
            ip: reemplazo.datos.ip,
            userAgent: reemplazo.datos.userAgent,
            rolSnapshot: reemplazo.datos.rolSnapshot,
            metadata: { reemplazaA: reemplazo.planillaId, nombreArchivo: p.nombreArchivo },
          },
          client
        );
        await eliminarBloqueada(client, reemplazo.planillaId, p.organizacionId, anterior.fila, {
          ...reemplazo.datos,
          motivo: "reemplazo",
          reemplazadaPor: id,
        });
        resultadoAnterior = { eliminada: true, rutaArchivo: anterior.fila.ruta_archivo ?? null };
      }
    }

    await client.query("COMMIT");
    return { id, anterior: resultadoAnterior };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/** Quién borra y desde dónde: se copia al evento PLANILLA_ELIMINADA. */
export interface DatosBorrado {
  usuarioOrganizacionId: string;
  ip?: string;
  userAgent?: string;
  rolSnapshot?: string;
  /** "eliminacion" (DELETE del usuario) o "reemplazo" (nueva versión del archivo). */
  motivo: "eliminacion" | "reemplazo";
  /** Solo en un reemplazo: id de la planilla nueva. */
  reemplazadaPor?: string;
}

export type MotivoNoEliminada = "NO_ENCONTRADA" | "COMPLETADA" | "ALTERADA";

export type ResultadoEliminacion =
  | { eliminada: true; rutaArchivo: string | null }
  | { eliminada: false; motivo: MotivoNoEliminada };

/** Columnas de la planilla bloqueada que se copian al evento de borrado. */
interface FilaBloqueada {
  nombre_archivo_original: string;
  periodo_mes: number | null;
  periodo_anio: number | null;
  hash_original: string | null;
  ruta_archivo: string | null;
  estado_integridad: string | null;
  estado: string;
}

/**
 * Bloquea la planilla (SELECT … FOR UPDATE) dentro de la transacción de `client`
 * y dice si se puede borrar. No hace BEGIN, COMMIT ni ROLLBACK: eso es de quien llama.
 * Nunca deja borrar una planilla con integridad ALTERADA (es evidencia).
 * Una COMPLETADA solo se borra si `permitirCompletada` es true: lo usa el
 * reemplazo por carga (misma planilla subida de nuevo); el borrado manual
 * desde la API sigue rechazándola.
 */
async function bloquearParaEliminar(
  client: PoolClient,
  id: string,
  organizacionId: string,
  permitirCompletada = false
): Promise<{ fila: FilaBloqueada } | { motivo: MotivoNoEliminada }> {
  // FOR UPDATE bloquea la fila hasta el COMMIT: nadie puede cambiar su
  // estado entre la comprobación y el DELETE.
  const r = await client.query(
    `SELECT p.nombre_archivo_original, p.periodo_mes, p.periodo_anio,
            p.hash_original, p.ruta_archivo, p.estado_integridad,
            e.codigo AS estado
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
      WHERE p.id = $1 AND p.organizacion_id = $2
      FOR UPDATE OF p`,
    [id, organizacionId]
  );
  const fila: FilaBloqueada | undefined = r.rows[0];
  if (!fila) return { motivo: "NO_ENCONTRADA" };
  if (fila.estado === "COMPLETADA" && !permitirCompletada) return { motivo: "COMPLETADA" };
  if (fila.estado_integridad === "ALTERADA") return { motivo: "ALTERADA" };
  return { fila };
}

/**
 * Borra una planilla ya bloqueada por `bloquearParaEliminar` y registra
 * PLANILLA_ELIMINADA, dentro de la transacción de `client`. Los eventos
 * anteriores se conservan (la 009 quitó la clave foránea con ON DELETE CASCADE).
 */
async function eliminarBloqueada(
  client: PoolClient,
  id: string,
  organizacionId: string,
  fila: FilaBloqueada,
  datos: DatosBorrado
): Promise<void> {
  await client.query("DELETE FROM valia.planillas WHERE id = $1", [id]);

  const periodo = fila.periodo_anio && fila.periodo_mes
    ? `${fila.periodo_anio}-${String(fila.periodo_mes).padStart(2, "0")}`
    : null;
  await guardarEvento(
    {
      planillaId: id,
      usuarioOrganizacionId: datos.usuarioOrganizacionId,
      organizacionId,
      tipoEvento: "PLANILLA_ELIMINADA",
      descripcion: datos.motivo === "reemplazo"
        ? "La planilla se eliminó al cargar una nueva versión del archivo."
        : "La planilla fue eliminada por el usuario.",
      ip: datos.ip,
      userAgent: datos.userAgent,
      rolSnapshot: datos.rolSnapshot,
      metadata: {
        motivo: datos.motivo,
        ...(datos.reemplazadaPor ? { reemplazadaPor: datos.reemplazadaPor } : {}),
        nombreArchivo: fila.nombre_archivo_original,
        periodo,
        estado: fila.estado,
        huella: fila.hash_original ? String(fila.hash_original).slice(0, 8) : null,
      },
    },
    client
  );
}

/**
 * Borra la planilla y registra PLANILLA_ELIMINADA en una sola transacción:
 * o quedan las dos cosas, o ninguna.
 * Nunca borra una planilla COMPLETADA ni una con integridad ALTERADA.
 */
export async function eliminarPlanillaBd(
  id: string,
  organizacionId: string,
  datos: DatosBorrado
): Promise<ResultadoEliminacion> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const b = await bloquearParaEliminar(client, id, organizacionId);
    if ("motivo" in b) {
      await client.query("ROLLBACK");
      return { eliminada: false, motivo: b.motivo };
    }

    await eliminarBloqueada(client, id, organizacionId, b.fila, datos);

    await client.query("COMMIT");
    return { eliminada: true, rutaArchivo: b.fila.ruta_archivo ?? null };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
