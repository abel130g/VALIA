import { createHash } from "crypto";
import { EmpleadoSIPE, EmpleadoValidado, contarResultados } from "../service/normalizador";
import type { PlanillaGuardada } from "../service/almacen";
import {
  guardarPlanillaCompleta,
  cambiarEstado,
  actualizarRegistro,
  eliminarPlanillaBd,
  NuevoRegistro,
} from "../repositories/planillaRepository";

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
  idAlmacen: string; // UUID, el mismo id del almacén
  organizacionId: string;
  usuarioOrganizacionId: string;
  empleados: EmpleadoValidado[];
  nombreArchivo: string;
  buffer: Buffer;
  periodo?: string;
  snapshot: PlanillaGuardada;
}

export async function guardarPlanillaProcesada(p: ParametrosGuardado) {
  const { mes, anio } = parsearPeriodo(p.periodo);
  const resumen = contarResultados(p.empleados);

  const filasConError = new Set(
    p.snapshot.errores.map((error) => error.fila)
  ).size;

  const id = await guardarPlanillaCompleta(
    {
      id: p.idAlmacen,
      organizacionId: p.organizacionId,
      usuarioOrganizacionId: p.usuarioOrganizacionId,
      nombreArchivo: p.nombreArchivo,
      formato: p.nombreArchivo.split(".").pop()?.toLowerCase() ?? "desconocido",
      tamanoBytes: p.buffer.length,
      hashOriginal: createHash("sha256").update(p.buffer).digest("hex"),
      periodoMes: mes,
      periodoAnio: anio,
    },
    p.empleados.map(aRegistro),
    resumen.conErrores > 0 ? "PENDIENTE" : "COMPLETADA",
    {
      razonSocialReportada: p.snapshot.nombreEmpresa,
      periodoReportado: p.snapshot.periodo,
      datosAdicionales: {
        nombreEmpresa: p.snapshot.nombreEmpresa,
        periodo: p.snapshot.periodo,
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
    }
  );
  return { id, ...resumen };
}

export async function sincronizarEstado(
  idPlanilla: string,
  estado: string,
  usuarioOrganizacionId: string
) {
  if (!esUuid(idPlanilla)) return;
  await cambiarEstado(idPlanilla, estado.toUpperCase(), usuarioOrganizacionId);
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

export async function eliminarPlanillaPersistida(idPlanilla: string) {
  if (!esUuid(idPlanilla)) return;
  await eliminarPlanillaBd(idPlanilla);
}