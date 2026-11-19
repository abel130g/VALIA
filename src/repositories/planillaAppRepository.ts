import { pool } from "../db/pool";
import type { PlanillaGuardada, EstadoPlanilla } from "../service/almacen";
import type { EmpleadoValidado } from "../service/normalizador";
import {
  armarIntegridad,
  verificarIntegridadPlanilla,
} from "../service/integridadService";
import { problemasDePlanilla } from "../service/planillaService";
import { esPeriodoValido } from "../service/calculosCSS";

type MetadataPlanilla = {
  nombreEmpresa?: string;
  periodo?: string;
  periodoDetectado?: string | null;
  errores?: PlanillaGuardada["errores"];
  declarados?: PlanillaGuardada["declarados"];
  verificacionCSS?: PlanillaGuardada["verificacionCSS"];
  totalAnomalias?: number;
  camposInferidos?: PlanillaGuardada["camposInferidos"];
};

function objeto(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

export function estadoAplicacion(codigo: string): EstadoPlanilla {
  switch (String(codigo || "").toUpperCase()) {
    case "COMPLETADA":
      return "completada";
    case "CORREGIDA":
      return "corregida";
    case "RECHAZADA":
      return "rechazada";
    case "RECIBIDA":
    case "PENDIENTE":
    default:
      return "pendiente";
  }
}

export function periodoDesdeColumnas(mes: unknown, anio: unknown): string {
  const m = Number(mes);
  const a = Number(anio);
  if (Number.isInteger(a) && Number.isInteger(m) && m >= 1 && m <= 12) {
    return `${a}-${String(m).padStart(2, "0")}`;
  }
  return "Sin período";
}

/**
 * PB-19: al leer, un período vacío vuelve como el texto "Sin período"
 * (periodoDesdeColumnas). Ese texto es para mostrar: al guardar se
 * vuelve a escribir vacío para no convertirlo en dato.
 */
function periodoGuardable(periodo: string | undefined): string {
  return esPeriodoValido(periodo) ? periodo : "";
}

function metadataDe(planilla: PlanillaGuardada): MetadataPlanilla {
  return {
    nombreEmpresa: planilla.nombreEmpresa,
    periodo: periodoGuardable(planilla.periodo),
    periodoDetectado: planilla.periodoDetectado,
    errores: planilla.errores,
    declarados: planilla.declarados,
    verificacionCSS: planilla.verificacionCSS,
    totalAnomalias: planilla.totalAnomalias ?? 0,
    camposInferidos: planilla.camposInferidos ?? [],
  };
}

export async function listarPlanillasApp(organizacionId: string) {
  const r = await pool.query(
    `SELECT p.id, p.nombre_archivo_original, p.formato, p.fecha_carga,
            p.periodo_mes, p.periodo_anio,
            p.estado_integridad, p.fecha_verificacion,
            e.codigo AS estado,
            o.razon_social, dpr.datos_adicionales,
            u.nombres AS subido_por_nombres, u.apellidos AS subido_por_apellidos,
            (SELECT COUNT(*)::int
               FROM valia.registros_planilla rp
              WHERE rp.planilla_id = p.id) AS total_registros
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
       JOIN valia.organizaciones o ON o.id = p.organizacion_id
       LEFT JOIN valia.datos_patronales_reportados dpr ON dpr.planilla_id = p.id
       JOIN valia.usuario_organizacion uo ON uo.id = p.cargada_por_usuario_organizacion_id
       JOIN valia.usuarios u ON u.id = uo.usuario_id
      WHERE p.organizacion_id = $1
      ORDER BY p.fecha_carga DESC`,
    [organizacionId]
  );

  return Promise.all(
    r.rows.map(async (row) => {
      const meta = objeto(row.datos_adicionales) as MetadataPlanilla;
      const errores = Array.isArray(meta.errores) ? meta.errores : [];

      let integridad;
      try {
        integridad = (await verificarIntegridadPlanilla(row.id, organizacionId)) ?? undefined;
      } catch (e) {
        integridad = armarIntegridad(row.estado_integridad, row.fecha_verificacion);
      }

      const nombreCompleto = `${row.subido_por_nombres || ''} ${row.subido_por_apellidos || ''}`.trim();

      return {
        id: row.id,
        nombreEmpresa: meta.nombreEmpresa || row.razon_social || "Organización",
        periodo: meta.periodo || periodoDesdeColumnas(row.periodo_mes, row.periodo_anio),
        nombreArchivo: row.nombre_archivo_original,
        fechaCarga: new Date(row.fecha_carga).toISOString(),
        estado: estadoAplicacion(row.estado),
        totalEmpleados: Number(row.total_registros ?? 0),
        totalErrores: errores.length,
        totalAnomalias: Number(meta.totalAnomalias ?? 0),
        integridad,
        subidoPor: nombreCompleto || "Usuario del sistema",
      };
    })
  );
}

/**
 * Planilla que una carga nueva reemplaza: mismo nombre de archivo (sin
 * distinguir mayúsculas) y misma organización, en cualquier estado salvo
 * rechazada. Incluye COMPLETADA: subir de nuevo el mismo archivo lo reemplaza
 * (deuda técnica del S7: antes quedaba duplicado). Una ALTERADA se encuentra
 * pero no se borra (ver bloquearParaEliminar). Si hay varias, la más reciente.
 * Consulta propia: listarPlanillasApp reverificaba la huella de todas las planillas.
 */
export async function buscarPlanillaReemplazable(
  organizacionId: string,
  nombreArchivo: string
): Promise<string | null> {
  const r = await pool.query(
    `SELECT p.id
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
      WHERE p.organizacion_id = $1
        AND LOWER(p.nombre_archivo_original) = LOWER($2)
        AND e.codigo IN ('RECIBIDA', 'PENDIENTE', 'CORREGIDA', 'COMPLETADA')
      ORDER BY p.fecha_carga DESC
      LIMIT 1`,
    [organizacionId, nombreArchivo]
  );
  return r.rows[0]?.id ?? null;
}

export async function obtenerPlanillaApp(
  id: string,
  organizacionId: string
): Promise<PlanillaGuardada | null> {
  const p = await pool.query(
    `SELECT p.*, e.codigo AS estado_codigo, o.razon_social,
            dpr.datos_adicionales, dpr.razon_social_reportada, dpr.periodo_reportado
       FROM valia.planillas p
       JOIN valia.estados_planilla e ON e.id = p.estado_id
       JOIN valia.organizaciones o ON o.id = p.organizacion_id
       LEFT JOIN valia.datos_patronales_reportados dpr ON dpr.planilla_id = p.id
      WHERE p.id = $1 AND p.organizacion_id = $2`,
    [id, organizacionId]
  );

  if ((p.rowCount ?? 0) === 0) return null;
  const row = p.rows[0];

  const regs = await pool.query(
    `SELECT numero_fila, datos_normalizados, tipo_documento, numero_documento, nombre_completo
       FROM valia.registros_planilla
      WHERE planilla_id = $1
      ORDER BY numero_fila NULLS LAST, created_at`,
    [id]
  );

  const meta = objeto(row.datos_adicionales) as MetadataPlanilla;
  const empleados = regs.rows.map((r) => {
    const normalizado = objeto(r.datos_normalizados);
    if (Object.keys(normalizado).length > 0) return normalizado as any;

    const partes = String(r.nombre_completo ?? "").trim().split(/\s+/);
    return {
      tipoDocumento: r.tipo_documento ?? "",
      numeroDocumento: r.numero_documento ?? "",
      numeroSeguroSocial: "",
      nombre: partes.shift() ?? "",
      apellido: partes.join(" "),
      sueldo: null,
      horasExtras: null,
      impuestoSobreRenta: null,
      decimoTercerMes: null,
      vacaciones: null,
      comisiones: null,
      bonificaciones: null,
      combustible: null,
      dieta: null,
      salarioEnEspecie: null,
      viaticos: null,
      gastoRepresentacion: null,
      impuestoSobreRentaGastoRepresentacion: null,
      decimoTercerMesGastoRepresentacion: null,
      primasProduccion: null,
      dividendo: null,
      participacionBeneficioIngresos: null,
      gratificacionAguinaldo: null,
      preaviso: null,
      indemnizacion: null,
    };
  });

  const filas = regs.rows.map((r, i) => Number(r.numero_fila ?? i + 1));
  const errores = Array.isArray(meta.errores) ? meta.errores : [];
  
  let integridad: PlanillaGuardada["integridad"];
  try {
    integridad = (await verificarIntegridadPlanilla(id, organizacionId)) ?? undefined;
  } catch (e) {
    console.error("[VALIA] No se pudo verificar la integridad:", e);
  }

  const periodo =
    meta.periodo || row.periodo_reportado || periodoDesdeColumnas(row.periodo_mes, row.periodo_anio);

  return {
    id: row.id,
    organizacionId: row.organizacion_id,
    usuarioOrganizacionId: row.cargada_por_usuario_organizacion_id,
    nombreEmpresa:
      meta.nombreEmpresa || row.razon_social_reportada || row.razon_social || "Organización",
    periodo,
    // PB-19: ausente en planillas anteriores (recalcularCSS usa entonces `periodo`).
    ...("periodoDetectado" in meta ? { periodoDetectado: meta.periodoDetectado ?? null } : {}),
    problemasPlanilla: problemasDePlanilla({ periodo }),
    nombreArchivo: row.nombre_archivo_original,
    fechaCarga: new Date(row.fecha_carga).toISOString(),
    estado: estadoAplicacion(row.estado_codigo),
    totalEmpleados: empleados.length,
    totalErrores: errores.length,
    empleados: empleados as PlanillaGuardada["empleados"],
    filas,
    errores,
    formato: row.formato,
    declarados: Array.isArray(meta.declarados) ? meta.declarados : [],
    verificacionCSS: Array.isArray(meta.verificacionCSS) ? meta.verificacionCSS : [],
    totalAnomalias: Number(meta.totalAnomalias ?? 0),
    camposInferidos: Array.isArray(meta.camposInferidos) ? meta.camposInferidos : [],
    integridad,
  };
}

export async function guardarMetadatosPlanillaApp(planilla: PlanillaGuardada): Promise<void> {
  await pool.query(
    `INSERT INTO valia.datos_patronales_reportados
       (planilla_id, razon_social_reportada, periodo_reportado, datos_adicionales)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (planilla_id) DO UPDATE SET
       razon_social_reportada = EXCLUDED.razon_social_reportada,
       periodo_reportado = EXCLUDED.periodo_reportado,
       datos_adicionales = EXCLUDED.datos_adicionales`,
    [
      planilla.id,
      planilla.nombreEmpresa || null,
      periodoGuardable(planilla.periodo) || null,
      JSON.stringify(metadataDe(planilla)),
    ]
  );
}

export async function actualizarRegistrosValidadosApp(
  planillaId: string,
  validados: EmpleadoValidado[]
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const v of validados) {
      const emp = v.empleado;
      await client.query(
        `UPDATE valia.registros_planilla
            SET tipo_documento = $3, numero_documento = $4, nombre_completo = $5,
                datos_normalizados = $6, estado_validacion = $7, updated_at = NOW()
          WHERE planilla_id = $1 AND numero_fila = $2`,
        [
          planillaId,
          v.fila,
          emp.tipoDocumento || null,
          emp.numeroDocumento || null,
          `${emp.nombre} ${emp.apellido}`.trim() || null,
          JSON.stringify(emp),
          v.valido ? "VALIDO" : "PENDIENTE",
        ]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function actualizarResultadoPlanillaApp(planilla: PlanillaGuardada): Promise<void> {
  const filasConError = new Set(planilla.errores.map((e) => e.fila)).size;
  const validos = Math.max(0, planilla.totalEmpleados - filasConError);

  const actualizado = await pool.query(
    `UPDATE valia.resultado_planilla
        SET total_registros = $2, registros_validos = $3, registros_con_error = $4,
            total_advertencias = $5, fecha_fin = NOW()
      WHERE id = (
        SELECT id FROM valia.resultado_planilla
         WHERE planilla_id = $1
         ORDER BY numero_version DESC
         LIMIT 1
      )`,
    [
      planilla.id,
      planilla.totalEmpleados,
      validos,
      filasConError,
      planilla.totalAnomalias ?? 0,
    ]
  );

  if ((actualizado.rowCount ?? 0) === 0) {
    await pool.query(
      `INSERT INTO valia.resultado_planilla
         (planilla_id, numero_version, total_registros, registros_validos,
          registros_con_error, total_advertencias, fecha_inicio, fecha_fin)
       VALUES ($1, 1, $2, $3, $4, $5, NOW(), NOW())`,
      [
        planilla.id,
        planilla.totalEmpleados,
        validos,
        filasConError,
        planilla.totalAnomalias ?? 0,
      ]
    );
  }
}
