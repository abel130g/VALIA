import { EmpleadoSIPE, EmpleadoValidado, contarResultados } from "../service/normalizador";
import type { PlanillaGuardada } from "../service/almacen";
import {
  guardarPlanillaCompleta,
  cambiarEstado,
  actualizarRegistro,
  eliminarPlanillaBd,
  NuevoRegistro,
  DatosBorrado,
  ResultadoEliminacion,
  ReemplazoPlanilla,
} from "../repositories/planillaRepository";
import type { DatosActor } from "../repositories/eventoRepository";
import { calcularSha256, guardarOriginal, eliminarOriginal } from "../service/huella";
import { marcarVerificadaInicial, verificarIntegridadPlanilla } from "../service/integridadService";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esUuid = (s: string) => UUID.test(s);

export function aRegistro(e: EmpleadoValidado): NuevoRegistro {
  const emp = e.empleado;
  return {
    numeroFila: e.fila,
    tipoDocumento: emp.tipoDocumento || undefined,
    numeroDocumento: emp.numeroDocumento || undefined,
    nombreCompleto: `${emp.nombre} ${emp.apellido}`.trim() || undefined,
    datosNormalizados: emp,
    estadoValidacion: e.valido ? "VALIDO" : "PENDIENTE",
  };
}

function parsearPeriodo(periodo?: string): { mes?: number; anio?: number } {
  const m = periodo?.match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return {};
  const mes = Number(m[2]);
  return { anio: Number(m[1]), mes: mes >= 1 && mes <= 12 ? mes : undefined };
}

export interface ParametrosGuardado {
  idAlmacen: string; // UUID de la planilla
  organizacionId: string;
  usuarioOrganizacionId: string;
  empleados: EmpleadoValidado[];
  nombreArchivo: string;
  buffer: Buffer;
  periodo?: string;
  snapshot: PlanillaGuardada;
  /** Planilla anterior del mismo archivo que esta sustituye (ver buscarPlanillaReemplazable). */
  reemplaza?: ReemplazoPlanilla;
  /** Quién carga y desde dónde (ip, user agent, rol): va en los eventos de la carga. */
  actor?: DatosActor;
}

/**
 * Orden del reemplazo (el disco no es transaccional):
 *   1. se guarda el original nuevo en disco;
 *   2. una transacción inserta la nueva, escribe los eventos y borra la anterior;
 *   3. tras el COMMIT se borra el original anterior.
 * Si 2 falla, se borra el original nuevo y la anterior queda intacta (BD y disco).
 * Si 3 falla, queda un archivo huérfano, nunca una planilla perdida.
 */
export async function guardarPlanillaProcesada(p: ParametrosGuardado) {
  const { mes, anio } = parsearPeriodo(p.periodo);
  const resumen = contarResultados(p.empleados);

  const filasConError = new Set(
    p.snapshot.errores.map((error) => error.fila)
  ).size;

  // Antes se buscaba el duplicado con listarPlanillasApp, que de paso
  // reverificaba la huella. Se reverifica aquí para que la transacción vea un
  // estado_integridad al día y no borre un original manipulado (ALTERADA).
  if (p.reemplaza) {
    try {
      await verificarIntegridadPlanilla(p.reemplaza.planillaId, p.organizacionId);
    } catch (e) {
      console.error("[VALIA] No se pudo reverificar la planilla que se reemplaza:", e);
    }
  }

  // Huella y copia del archivo original (para verificar integridad después)
  const hash = calcularSha256(p.buffer);
  const rutaArchivo = await guardarOriginal(p.idAlmacen, p.buffer);

  let guardado: Awaited<ReturnType<typeof guardarPlanillaCompleta>>;
  try {
    guardado = await guardarPlanillaCompleta(
      {
        id: p.idAlmacen,
        organizacionId: p.organizacionId,
        usuarioOrganizacionId: p.usuarioOrganizacionId,
        nombreArchivo: p.nombreArchivo,
        formato: p.nombreArchivo.split(".").pop()?.toLowerCase() ?? "desconocido",
        tamanoBytes: p.buffer.length,
        hashOriginal: hash,
        rutaArchivo,
        periodoMes: mes,
        periodoAnio: anio,
        actor: p.actor,
      },
      p.empleados.map(aRegistro),
      // Sprint 6: las anomalías de cálculo CSS también dejan la planilla PENDIENTE
      // (igual que en server.ts). Antes quedaba COMPLETADA = solo lectura y sin descarga.
      resumen.conErrores > 0 || (p.snapshot.totalAnomalias ?? 0) > 0 ? "PENDIENTE" : "COMPLETADA",
      {
        razonSocialReportada: p.snapshot.nombreEmpresa,
        periodoReportado: p.snapshot.periodo,
        datosAdicionales: {
          nombreEmpresa: p.snapshot.nombreEmpresa,
          periodo: p.snapshot.periodo,
          // PB-19: período del documento (null si no lo trae); decide la tasa patronal.
          periodoDetectado: p.snapshot.periodoDetectado ?? null,
          errores: p.snapshot.errores,
          declarados: p.snapshot.declarados ?? [],
          verificacionCSS: p.snapshot.verificacionCSS ?? [],
          totalAnomalias: p.snapshot.totalAnomalias ?? 0,
          camposInferidos: p.snapshot.camposInferidos ?? [],
        },
      },
      {
        totalRegistros: p.snapshot.totalEmpleados,
        registrosValidos: Math.max(0, p.snapshot.totalEmpleados - filasConError),
        registrosConError: filasConError,
        totalAdvertencias: p.snapshot.totalAnomalias ?? 0,
      },
      p.reemplaza
    );
  } catch (e) {
    await eliminarOriginal(rutaArchivo); // no dejar archivos huérfanos
    throw e;
  }
  const { id, anterior } = guardado;

  // Después del COMMIT: un unlink no se puede revertir. eliminarOriginal no
  // lanza; si falla, lo registra en consola y la carga sigue siendo correcta.
  if (anterior?.eliminada && anterior.rutaArchivo) {
    await eliminarOriginal(anterior.rutaArchivo);
  }

  // Si esto falla la planilla ya está guardada: el estado de integridad
  // quedará vacío y se calculará la primera vez que se consulte.
  try {
    await marcarVerificadaInicial(id, p.organizacionId, hash);
  } catch (e) {
    console.error("[VALIA] No se pudo registrar la integridad inicial:", e);
  }

  return { id, reemplazada: anterior?.eliminada === true, ...resumen };
}

export async function sincronizarEstado(
  idPlanilla: string,
  estado: string,
  usuarioOrganizacionId: string,
  actor?: DatosActor
) {
  if (!esUuid(idPlanilla)) return;
  await cambiarEstado(idPlanilla, estado.toUpperCase(), usuarioOrganizacionId, actor);
}

export async function sincronizarEmpleado(
  idPlanilla: string,
  fila: number,
  empleado: EmpleadoSIPE,
  valido: boolean
) {
  if (!esUuid(idPlanilla)) return;
  await actualizarRegistro(
    idPlanilla,
    fila,
    aRegistro({ id: "", fila, empleado, valido, errores: [] })
  );
}

export async function eliminarPlanillaPersistida(
  idPlanilla: string,
  organizacionId: string,
  datos: DatosBorrado
): Promise<ResultadoEliminacion> {
  if (!esUuid(idPlanilla)) return { eliminada: false, motivo: "NO_ENCONTRADA" };

  const r = await eliminarPlanillaBd(idPlanilla, organizacionId, datos);
  // El archivo se borra después del COMMIT: un unlink no se puede revertir.
  if (r.eliminada && r.rutaArchivo) await eliminarOriginal(r.rutaArchivo);
  return r;
}