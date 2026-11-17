// ============================================================
// calculosCSS.ts
// ============================================================
//
// Reglas de negocio de VALIA para las cuotas de la CSS.
//
// Este módulo es la ÚNICA fuente de verdad para recalcular
// Seguro Social y Seguro Educativo (cuotas obreras) y la
// cuota patronal del Seguro Social (PB-19). No sabe de dónde vienen
// los datos (PDF, XLSX o CSV): recibe el empleado ya
// estandarizado y los montos que la empresa declaró.
//
// Es puro (sin E/S, sin Gemini), así que se prueba con
// pruebas unitarias sin necesidad de API Key.
// ============================================================

import { EmpleadoSIPE, numero } from "./normalizador";

// ============================================================
// CONFIGURACIÓN
// ============================================================

/**
 * Tasas en puntos básicos (1 pb = 0.01 %) para operar con
 * enteros y evitar errores de coma flotante.
 *
 * - Seguro Social, cuota obrera: 9.75 %  (sin cambio con la Ley 462 de 2025)
 * - Seguro Educativo, cuota obrera: 1.25 %
 */
export const TASAS_OBRERAS = {
  seguroSocial: 975,
  seguroEducativo: 125
} as const;

/**
 * Cuota PATRONAL del Seguro Social, en puntos básicos, con su
 * vigencia (Ley 462 de 2025). Sube por tramos, así que la tasa
 * depende del PERÍODO de la planilla, no de la fecha de carga.
 *
 * - hasta 2027-02:       13.25 %
 * - 2027-03 a 2029-02:   14.25 %
 * - desde 2029-03:       15.25 %
 *
 * `desde` y `hasta` son "AAAA-MM" inclusivos; null = sin límite.
 * Es una constante en código a propósito (propuesta de Backend,
 * la revisa el equipo en la MR): cambia por ley, no por
 * configuración, y así no hace falta tabla ni migración.
 * El décimo tercer mes queda fuera (tiene tasa propia).
 */
export const TASAS_PATRONALES: readonly {
  desde: string | null;
  hasta: string | null;
  tasaPb: number;
}[] = [
  { desde: null, hasta: "2027-02", tasaPb: 1325 },
  { desde: "2027-03", hasta: "2029-02", tasaPb: 1425 },
  { desde: "2029-03", hasta: null, tasaPb: 1525 }
];

/**
 * Conceptos que forman la base cotizable.
 *
 * PENDIENTE DE CONFIRMAR CON EL PRODUCT OWNER:
 * según "Información del Sistema", el sueldo es la base
 * principal y las comisiones forman parte del salario
 * cotizable. Horas extras y vacaciones son salario.
 *
 * Quedan FUERA a propósito:
 * - Décimo tercer mes: cotiza con una tasa propia.
 * - Indemnización y preaviso: exentos de cuotas regulares.
 * - Viáticos, dieta, combustible (reembolso): dependen del caso.
 */
export const CAMPOS_BASE_COTIZABLE: (keyof EmpleadoSIPE)[] = [
  "sueldo",
  "horasExtras",
  "vacaciones",
  "comisiones"
];

/**
 * Diferencia máxima aceptada, en centavos.
 *
 * Existe porque cada empresa redondea distinto:
 * 750.00 × 9.75 % = 73.125 → unas declaran 73.13 y otras 73.12.
 */
export const TOLERANCIA_CENTAVOS = 1;

// ============================================================
// TIPOS
// ============================================================

export type EstadoCalculo = "OK" | "Anomalía" | "No verificable";

export type ConceptoObrero = keyof typeof TASAS_OBRERAS;

export type Concepto = ConceptoObrero | "cuotaPatronal";

/**
 * Montos que la empresa declaró en su planilla.
 * null = la planilla no trae esa columna o la celda está vacía.
 */
export interface MontosDeclarados {
  seguroSocial: number | null;
  seguroEducativo: number | null;
  /**
   * Cuota patronal declarada para ESE trabajador. Opcional
   * porque las planillas guardadas antes de PB-19 no la tienen.
   */
  cuotaPatronal?: number | null;
}

export interface VerificacionConcepto {
  concepto: Concepto;
  /** null = no se conoce la tasa (cuota patronal sin período). */
  tasaPorcentaje: number | null;
  declarado: number | null;
  calculado: number | null;
  diferencia: number | null;
  estado: EstadoCalculo;
}

export interface VerificacionCalculo {
  fila: number;
  baseCotizable: number | null;
  conceptos: VerificacionConcepto[];
  estado: EstadoCalculo;
  mensajes: string[];
}

export interface ResumenVerificacion {
  verificaciones: VerificacionCalculo[];
  totalAnomalias: number;
  totalVerificados: number;
  totalNoVerificables: number;
}

export const DECLARADOS_VACIOS: MontosDeclarados = {
  seguroSocial: null,
  seguroEducativo: null,
  cuotaPatronal: null
};

// ============================================================
// PERÍODO Y TASA PATRONAL
// ============================================================

const PATRON_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

/** true si el período tiene la forma "AAAA-MM" con un mes válido. */
export function esPeriodoValido(periodo: unknown): periodo is string {
  return typeof periodo === "string" && PATRON_PERIODO.test(periodo);
}

/**
 * Tasa patronal (en puntos básicos) vigente en el período.
 * Devuelve null si el período está vacío o mal formado: sin
 * período no se sabe qué tasa aplica y NO se supone una.
 *
 * Con el formato "AAAA-MM" validado, comparar cadenas equivale
 * a comparar fechas ("2027-02" < "2027-03").
 */
export function tasaPatronal(periodo: string | null | undefined): number | null {
  if (!esPeriodoValido(periodo)) return null;

  const tramo = TASAS_PATRONALES.find(
    (t) =>
      (t.desde === null || periodo >= t.desde) &&
      (t.hasta === null || periodo <= t.hasta)
  );

  return tramo?.tasaPb ?? null;
}

// ============================================================
// UTILIDADES NUMÉRICAS
// ============================================================

/**
 * Convierte un monto declarado a número usando la MISMA regla
 * que el normalizador (formato acordado por el equipo: sin
 * separador de miles; punto o coma decimal). Si el monto no
 * cumple el formato, devuelve null y la fila queda
 * "No verificable" en vez de compararse con un valor dudoso.
 */
export function parsearMonto(valor: unknown): number | null {
  const resultado = numero(valor);
  return typeof resultado === "number" ? resultado : null;
}

function aCentavos(monto: number): number {
  return Math.round(monto * 100);
}

function aMonto(centavos: number): number {
  return centavos / 100;
}

/**
 * Aplica una tasa en puntos básicos a una base en centavos,
 * redondeando la mitad hacia arriba (73.125 → 73.13).
 */
function aplicarTasa(baseCentavos: number, tasaPb: number): number {
  return Math.round((baseCentavos * tasaPb) / 10_000);
}

// ============================================================
// BASE COTIZABLE
// ============================================================

/**
 * Suma los conceptos cotizables. Devuelve null si no hay un
 * sueldo numérico o si algún concepto tiene formato inválido.
 */
export function calcularBaseCotizable(
  empleado: EmpleadoSIPE,
  campos: (keyof EmpleadoSIPE)[] = CAMPOS_BASE_COTIZABLE
): number | null {
  if (typeof empleado.sueldo !== "number" || !Number.isFinite(empleado.sueldo)) {
    return null;
  }

  let totalCentavos = 0;

  for (const campo of campos) {
    const valor = empleado[campo];

    if (valor === null || valor === undefined) continue;

    // Un monto con formato inválido (queda como texto para que
    // el usuario lo corrija) impide calcular una base confiable.
    if (typeof valor !== "number" || !Number.isFinite(valor)) return null;

    totalCentavos += aCentavos(valor);
  }

  return aMonto(totalCentavos);
}

// ============================================================
// VERIFICACIÓN
// ============================================================

function verificarConcepto(
  concepto: Concepto,
  tasaPb: number | null,
  baseCotizable: number | null,
  declarado: number | null
): VerificacionConcepto {
  const calculado =
    baseCotizable === null || tasaPb === null
      ? null
      : aMonto(aplicarTasa(aCentavos(baseCotizable), tasaPb));

  const resultado: VerificacionConcepto = {
    concepto,
    tasaPorcentaje: tasaPb === null ? null : tasaPb / 100,
    declarado,
    calculado,
    diferencia: null,
    estado: "No verificable"
  };

  // Sin monto declarado o sin base no hay nada que comparar.
  if (declarado === null || calculado === null) {
    return resultado;
  }

  const diferenciaCentavos = aCentavos(declarado) - aCentavos(calculado);

  resultado.diferencia = aMonto(diferenciaCentavos);
  resultado.estado =
    declarado < 0 || Math.abs(diferenciaCentavos) > TOLERANCIA_CENTAVOS
      ? "Anomalía"
      : "OK";

  return resultado;
}

const NOMBRES_CONCEPTO: Record<Concepto, string> = {
  seguroSocial: "Seguro Social",
  seguroEducativo: "Seguro Educativo",
  cuotaPatronal: "Cuota patronal"
};

/**
 * Verifica las cuotas de un trabajador.
 *
 * `periodo` ("AAAA-MM") decide la tasa patronal. Debe ser el
 * período que trae el DOCUMENTO: si no lo trae, se pasa null y
 * la cuota patronal queda "No verificable" (nunca "Anomalía").
 * Las cuotas obreras no dependen del período.
 */
export function verificarCalculos(
  empleado: EmpleadoSIPE,
  declarados: MontosDeclarados,
  fila: number,
  periodo: string | null = null
): VerificacionCalculo {
  const baseCotizable = calcularBaseCotizable(empleado);

  const obreras = (Object.keys(TASAS_OBRERAS) as ConceptoObrero[]).map(
    (concepto) =>
      verificarConcepto(
        concepto,
        TASAS_OBRERAS[concepto],
        baseCotizable,
        declarados[concepto] ?? null
      )
  );

  // Misma base cotizable que el Seguro Social y misma tolerancia.
  // `?? null`: las planillas guardadas antes de PB-19 no traen la
  // clave, y undefined no debe colarse en la comparación.
  const patronal = verificarConcepto(
    "cuotaPatronal",
    tasaPatronal(periodo),
    baseCotizable,
    declarados.cuotaPatronal ?? null
  );

  const conceptos = [...obreras, patronal];

  const mensajes: string[] = [];

  for (const c of conceptos) {
    if (c.estado !== "Anomalía") continue;

    mensajes.push(
      `${NOMBRES_CONCEPTO[c.concepto]}: declarado ${c.declarado?.toFixed(2)}, ` +
      `esperado ${c.calculado?.toFixed(2)} (${c.tasaPorcentaje}% de ${baseCotizable?.toFixed(2)}` +
      (c.concepto === "cuotaPatronal" ? `, tasa vigente en ${periodo}).` : `).`)
    );
  }

  let estado: EstadoCalculo = "No verificable";

  if (conceptos.some((c) => c.estado === "Anomalía")) {
    estado = "Anomalía";
  } else if (conceptos.some((c) => c.estado === "OK")) {
    estado = "OK";
  }

  return { fila, baseCotizable, conceptos, estado, mensajes };
}

/**
 * Verifica toda la planilla. `declarados` y `filas` son
 * paralelos a `empleados` (misma posición = mismo trabajador).
 * `periodo`: el del documento, o null si no lo trae.
 */
export function verificarPlanilla(
  empleados: EmpleadoSIPE[],
  declarados: MontosDeclarados[],
  filas: number[],
  periodo: string | null = null
): ResumenVerificacion {
  const verificaciones = empleados.map((empleado, i) =>
    verificarCalculos(
      empleado,
      declarados[i] ?? DECLARADOS_VACIOS,
      filas[i] ?? i + 1,
      periodo
    )
  );

  return {
    verificaciones,
    totalAnomalias: verificaciones.filter((v) => v.estado === "Anomalía").length,
    totalVerificados: verificaciones.filter((v) => v.estado === "OK").length,
    totalNoVerificables: verificaciones.filter(
      (v) => v.estado === "No verificable"
    ).length
  };
}
