// ============================================================
// planillaService.ts
// ============================================================
//
// Punto de entrada único para convertir CUALQUIER archivo de
// planilla en el mismo formato estándar.
//
//   archivo ──► detectarFormato ──┬─► PDF ─────► Gemini (100 % IA)
//                                 └─► XLSX/XLS/CSV ─► SheetJS + mapeo de encabezados
//                                          │
//                                          ▼
//                          PlanillaEstandarizada (misma forma siempre)
//
// Lo que viene después (validación de formato, verificación de
// cálculos CSS, guardado y Excel) NO sabe de qué formato vino.
// ============================================================

import { detectarFormato, FormatoPlanilla } from "./detectorFormato";
import { ErrorProcesamiento } from "./errores";
import { extraerInformacion } from "./extractor";
import {
  ErrorExtraccion,
  extraerPDFConGemini,
  MapeoSIPE,
  mapearColumnasConGemini
} from "./geminiMapper";
import {
  buscarPeriodo,
  detectarFilaEncabezado,
  detectarNombreEmpresa,
  detectarPeriodo,
  EmpleadoNormalizado,
  normalizarFilas,
  normalizarObjetosPDF
} from "./normalizador";
import { esPeriodoValido, MontosDeclarados, parsearMonto } from "./calculosCSS";

// ============================================================
// LÍMITES
// ============================================================
//
// Una planilla real tiene, a lo sumo, unos miles de empleados.
// Un archivo con formato válido pero con cientos de miles de
// filas (dentro del límite de tamaño) hacía que la normalización
// tardara minutos y bloqueara el servidor. Se acota el número de
// filas de datos ANTES de procesarlas.
export const MAX_FILAS_DATOS = 20_000;

// ============================================================
// SALIDA ESTÁNDAR
// ============================================================

export interface PlanillaEstandarizada {
  formato: FormatoPlanilla;
  nombreEmpresa: string;
  /**
   * "2026-09". En PDF es "" si el documento no lo trae (no se
   * inventa: se reporta con `problemasDePlanilla`). En CSV/Excel
   * conserva el comportamiento anterior (mes actual si falta).
   */
  periodo: string;
  /**
   * Período tal como lo trae el DOCUMENTO, o null si no aparece.
   * Es el que decide la tasa patronal (PB-19): un período que
   * completó el sistema nunca se usa para verificar.
   */
  periodoDetectado: string | null;
  empleados: EmpleadoNormalizado[];
  /** Paralelo a `empleados`: deducciones que la empresa declaró. */
  declarados: MontosDeclarados[];
  /** Avisos de lectura que reportó la IA (solo PDF). */
  erroresExtraccion: ErrorExtraccion[];
  /** Valores que completó el sistema (no venían en el archivo). */
  camposInferidos: CampoInferido[];
}

/**
 * Registro de cada dato que el sistema completó por su cuenta.
 * Queda guardado para que un auditor distinga lo que envió la
 * empresa de lo que dedujo VALIA.
 */
export interface CampoInferido {
  fila: number;
  campo: string;
  valor: string;
  motivo: string;
}

// ============================================================
// INFERENCIA DEL TIPO DE DOCUMENTO
// ============================================================
//
// Si la planilla no trae "Tipo de Documento", se deduce del
// formato del número (tabla "Información del Sistema"). Los
// patrones son los mismos que usa el validador del normalizador.
// Un pasaporte no tiene formato fijo: se deja vacío para que el
// usuario lo complete en la vista de revisión.

const PATRONES_TIPO_DOCUMENTO: [RegExp, string][] = [
  [/^PE-\d+-\d+$/i, "Panameño en el Extranjero (PE)"],
  [/^N-\d+-\d+$/i, "Naturalizado (N)"],
  [/^E-\d+-\d+$/i, "Cédula de Extranjero (E)"],
  [/^\d+-\d+-\d+$/, "Cédula"]
];

export function inferirTipoDocumento(numeroDocumento: string): string | null {
  const numero = numeroDocumento.trim();
  if (!numero) return null;

  for (const [patron, tipo] of PATRONES_TIPO_DOCUMENTO) {
    if (patron.test(numero)) return tipo;
  }
  return null;
}

function completarTiposDocumento(empleados: EmpleadoNormalizado[]): CampoInferido[] {
  const inferidos: CampoInferido[] = [];

  for (const e of empleados) {
    if (e.empleado.tipoDocumento.trim()) continue;

    const tipo = inferirTipoDocumento(e.empleado.numeroDocumento);
    if (!tipo) continue;

    e.empleado.tipoDocumento = tipo;
    inferidos.push({
      fila: e.fila,
      campo: "tipoDocumento",
      valor: tipo,
      motivo: `Deducido del formato del número de documento (${e.empleado.numeroDocumento}).`
    });
  }

  return inferidos;
}

type ProcesadorFormato = (
  buffer: Buffer,
  nombreArchivo: string
) => Promise<PlanillaEstandarizada>;

// ============================================================
// PROBLEMAS DE LA PLANILLA (no de un trabajador)
// ============================================================
//
// HU-02: el sistema no completa valores faltantes, los reporta.
// Estos problemas son de la planilla entera, así que no van en
// `errores` (que son por fila y se recalculan con cada edición):
// se derivan siempre de los datos guardados.

export interface ProblemaPlanilla {
  campo: string;
  mensaje: string;
}

export const MENSAJE_PERIODO_FALTANTE =
  "El documento no indica el período de la planilla (mes y año). " +
  "Sin período no se puede verificar la cuota patronal.";

export function problemasDePlanilla(planilla: { periodo?: string | null }): ProblemaPlanilla[] {
  const problemas: ProblemaPlanilla[] = [];

  // Al leer de la base, un período vacío vuelve como "Sin período".
  if (!esPeriodoValido(planilla.periodo)) {
    problemas.push({ campo: "periodo", mensaje: MENSAJE_PERIODO_FALTANTE });
  }

  return problemas;
}

// ============================================================
// PROCESADOR: PDF (100 % IA)
// ============================================================

const procesarPDF: ProcesadorFormato = async (buffer) => {
  const resultado = await extraerPDFConGemini(buffer);

  if (!resultado.esPlanilla) {
    throw new ErrorProcesamiento(
      "NO_ES_PLANILLA",
      "El documento no corresponde a una planilla laboral.",
      422,
      resultado.errores
    );
  }

  const empleados = normalizarObjetosPDF(resultado.trabajadores);

  // normalizarObjetosPDF asigna fila = posición + 1.
  const declarados = empleados.map((e): MontosDeclarados => {
    const origen = resultado.trabajadores[e.fila - 1];
    return {
      seguroSocial: parsearMonto(origen?.cuotaSeguroSocial),
      seguroEducativo: parsearMonto(origen?.seguroEducativo),
      cuotaPatronal: parsearMonto(origen?.cuotaPatronal)
    };
  });

  return {
    formato: "pdf",
    nombreEmpresa: "SIN_EMPRESA",
    // Si el PDF no trae el período, queda vacío (antes: mes actual).
    periodo: resultado.periodo ?? "",
    periodoDetectado: resultado.periodo,
    empleados,
    declarados,
    erroresExtraccion: resultado.errores,
    camposInferidos: []
  };
};

// ============================================================
// PROCESADOR: XLSX / XLS / CSV
// ============================================================

/**
 * Si el modelo asignó la MISMA columna a nombre y apellido, es
 * una columna de nombre completo. En ese caso se deja solo en
 * `nombreCompleto` para que el normalizador la separe; si no,
 * nombre y apellido quedaban con el nombre completo repetido.
 */
export function ajustarMapeoNombreCompleto(mapeo: MapeoSIPE): MapeoSIPE {
  if (mapeo.nombre && mapeo.nombre === mapeo.apellido) {
    return {
      ...mapeo,
      nombreCompleto: mapeo.nombreCompleto ?? mapeo.nombre,
      nombre: null,
      apellido: null
    };
  }
  return mapeo;
}

/** Filas de totales o subtotales que no son trabajadores. */
export function esFilaDeTotales(fila: unknown[]): boolean {
  return fila.some((celda) =>
    /^\s*(sub\s*)?totale?s?\b/i.test(String(celda ?? ""))
  );
}

function indiceColumna(encabezados: string[], columna: string | null): number {
  if (!columna) return -1;
  const buscada = columna.trim().toLowerCase();
  return encabezados.findIndex((e) => e.trim().toLowerCase() === buscada);
}

/**
 * SheetJS solo reconoce UTF-8 en un CSV si el archivo empieza
 * con BOM. Sin él, "Cédula" se lee como "CÃ©dula" y la
 * validación del tipo de documento falla.
 *
 * Se decodifica el texto (UTF-8 o, si no es válido,
 * Windows-1252, típico de Excel en español) y se devuelve
 * como UTF-8 con BOM para que SheetJS lo lea bien siempre.
 */
export function normalizarCodificacionCSV(buffer: Buffer): Buffer {
  let texto: string;

  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    texto = new TextDecoder("windows-1252").decode(buffer);
  }

  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);

  return Buffer.from("﻿" + texto, "utf-8");
}

function crearProcesadorTabular(formato: FormatoPlanilla): ProcesadorFormato {
  return async (buffer, nombreArchivo) => {
    let extraccion;

    const entrada = formato === "csv" ? normalizarCodificacionCSV(buffer) : buffer;

    try {
      extraccion = await extraerInformacion(entrada, nombreArchivo);
    } catch (error) {
      throw new ErrorProcesamiento(
        "ARCHIVO_ILEGIBLE",
        "No se pudo leer el archivo. Verifica que no esté dañado ni protegido con contraseña.",
        422,
        error instanceof Error ? error.message : undefined
      );
    }

    const filasHoja = extraccion.hojas?.[0]?.filas;

    if (!filasHoja || filasHoja.length === 0) {
      throw new ErrorProcesamiento(
        "SIN_DATOS",
        "No se encontró información tabular en el archivo.",
        422
      );
    }

    const indiceEncabezado = detectarFilaEncabezado(filasHoja);
    const tabla = filasHoja.slice(indiceEncabezado);

    // La primera fila de `tabla` es el encabezado; el resto son datos.
    if (tabla.length - 1 > MAX_FILAS_DATOS) {
      throw new ErrorProcesamiento(
        "DEMASIADAS_FILAS",
        `El archivo tiene demasiadas filas (máximo ${MAX_FILAS_DATOS}). Divídelo en archivos más pequeños.`,
        413
      );
    }

    const encabezados = (tabla[0] || []).map((v) => String(v ?? "").trim());

    if (!encabezados.some((e) => e.length > 0)) {
      throw new ErrorProcesamiento(
        "SIN_ENCABEZADOS",
        "No se pudieron identificar encabezados en el archivo.",
        422
      );
    }

    const mapeo = ajustarMapeoNombreCompleto(
      await mapearColumnasConGemini(encabezados)
    );

    // normalizarFilas numera las filas como en la hoja original:
    // fila = indiceEncabezado + (índice en `tabla`) + 1.
    const filaDeTabla = (fila: number) => tabla[fila - indiceEncabezado - 1] ?? [];

    const empleados = normalizarFilas(tabla, mapeo, indiceEncabezado).filter(
      (e) => !(esFilaDeTotales(filaDeTabla(e.fila)) && !e.empleado.numeroDocumento)
    );
    const colSS = indiceColumna(encabezados, mapeo.cuotaSeguroSocial);
    const colSE = indiceColumna(encabezados, mapeo.seguroEducativo);
    const colCP = indiceColumna(encabezados, mapeo.cuotaPatronal);

    const declarados = empleados.map((e): MontosDeclarados => {
      const fila = filaDeTabla(e.fila);
      return {
        seguroSocial: colSS === -1 ? null : parsearMonto(fila[colSS]),
        seguroEducativo: colSE === -1 ? null : parsearMonto(fila[colSE]),
        cuotaPatronal: colCP === -1 ? null : parsearMonto(fila[colCP])
      };
    });

    return {
      formato,
      nombreEmpresa: detectarNombreEmpresa(filasHoja, indiceEncabezado),
      periodo: detectarPeriodo(filasHoja, indiceEncabezado),
      periodoDetectado: buscarPeriodo(filasHoja, indiceEncabezado),
      empleados,
      declarados,
      erroresExtraccion: [],
      camposInferidos: []
    };
  };
}

// ============================================================
// ENRUTADOR
// ============================================================

const PROCESADORES: Record<FormatoPlanilla, ProcesadorFormato> = {
  pdf: procesarPDF,
  xlsx: crearProcesadorTabular("xlsx"),
  xls: crearProcesadorTabular("xls"),
  csv: crearProcesadorTabular("csv")
};

/**
 * Convierte el archivo recibido en una PlanillaEstandarizada.
 *
 * Lanza:
 * - ErrorProcesamiento: problema con el archivo (4xx).
 * - ErrorGemini: problema con el servicio de IA (5xx o 422).
 */
export async function procesarArchivo(
  buffer: Buffer,
  nombreArchivo: string
): Promise<PlanillaEstandarizada> {
  const formato = detectarFormato(buffer, nombreArchivo);
  const resultado = await PROCESADORES[formato](buffer, nombreArchivo);

  if (resultado.empleados.length === 0) {
    throw new ErrorProcesamiento(
      "SIN_EMPLEADOS",
      "No se identificó ningún empleado en el archivo.",
      422
    );
  }

  // Vale para cualquier formato de origen.
  resultado.camposInferidos = completarTiposDocumento(resultado.empleados);

  return resultado;
}
