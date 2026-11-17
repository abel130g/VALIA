import * as fs from "fs";
import * as path from "path";

import {
  EmpleadoSIPE,
  ErrorValidacion
} from "./normalizador";

import {
  MontosDeclarados,
  VerificacionCalculo
} from "./calculosCSS";

// ============================================================
// TIPOS
// ============================================================

export type EstadoPlanilla =
  | "pendiente"
  | "corregida"
  | "completada"
  | "rechazada";

export interface PlanillaGuardada {
  id: string;
  nombreEmpresa: string;
  periodo: string;              // "2026-03"
  nombreArchivo: string;
  fechaCarga: string;           // ISO
  estado: EstadoPlanilla;
  totalEmpleados: number;
  totalErrores: number;
  empleados: EmpleadoSIPE[];
  filas: number[];              // fila original de cada empleado (paralelo a empleados)
  errores: ErrorValidacion[];   // errores con fila+campo
  organizacionId?: string;
  usuarioOrganizacionId?: string;
  // --- Verificación de cuotas (opcionales: las planillas
  //     guardadas antes de este cambio no los tienen) ---
  integridad?: { estado: "VERIFICADA" | "ALTERADA"; verificadaEn?: string };
  formato?: string;                          // pdf | xlsx | xls | csv
  declarados?: MontosDeclarados[];           // paralelo a empleados
  // --- PB-19 (opcionales por compatibilidad) ---
  periodoDetectado?: string | null;          // período del documento; decide la tasa patronal
  problemasPlanilla?: { campo: string; mensaje: string }[]; // p. ej. período faltante (HU-02)
  verificacionCSS?: VerificacionCalculo[];   // paralelo a empleados
  totalAnomalias?: number;
  camposInferidos?: {                        // datos que completó VALIA
    fila: number;
    campo: string;
    valor: string;
    motivo: string;
  }[];
}

const CARPETA = path.join(process.cwd(), "uploads");

// ============================================================
// UTILIDADES
// ============================================================

function asegurarCarpeta() {
  if (!fs.existsSync(CARPETA)) {
    fs.mkdirSync(CARPETA, { recursive: true });
  }
}

/**
 * Un id de planilla solo puede tener letras, números, guion y
 * guion bajo. Es exactamente lo que produce generarId
 * (EMPRESA_PERIODO_NNNN). Cualquier otra cosa —barras, puntos
 * dobles, %2e%2e— se rechaza para cerrar el path traversal:
 * sin esto, GET/DELETE /api/planillas/..%2Fpackage leía o
 * borraba archivos fuera de la carpeta uploads.
 */
const ID_VALIDO = /^[A-Za-z0-9_-]{1,120}$/;

export function esIdValido(id: string): boolean {
  return typeof id === "string" && ID_VALIDO.test(id);
}

function rutaPlanilla(id: string): string {
  if (!esIdValido(id)) {
    throw new Error("Identificador de planilla inválido.");
  }

  const ruta = path.join(CARPETA, `${id}.json`);

  // Defensa en profundidad: la ruta resuelta debe quedar dentro
  // de la carpeta uploads, nunca fuera.
  const dentro = path.resolve(ruta);
  const base = path.resolve(CARPETA) + path.sep;
  if (!dentro.startsWith(base)) {
    throw new Error("Identificador de planilla inválido.");
  }

  return ruta;
}

// ============================================================
// LISTAR
// ============================================================

export function listarPlanillas(): PlanillaGuardada[] {
  asegurarCarpeta();

  const archivos = fs
    .readdirSync(CARPETA)
    .filter((nombre) => nombre.endsWith(".json"));

  const planillas: PlanillaGuardada[] = [];

  for (const archivo of archivos) {
    try {
      const contenido = fs.readFileSync(
        path.join(CARPETA, archivo),
        "utf-8"
      );
      planillas.push(JSON.parse(contenido));
    } catch {
      // Ignoramos archivos corruptos
    }
  }

  // Ordenar por fecha de carga (más recientes primero)
  planillas.sort((a, b) =>
    b.fechaCarga.localeCompare(a.fechaCarga)
  );

  return planillas;
}

// ============================================================
// OBTENER
// ============================================================

export function obtenerPlanilla(
  id: string
): PlanillaGuardada | null {
  asegurarCarpeta();

  // Un id inválido no existe: se trata como "no encontrada" (404),
  // no como error interno.
  if (!esIdValido(id)) {
    return null;
  }

  const ruta = rutaPlanilla(id);

  if (!fs.existsSync(ruta)) {
    return null;
  }

  try {
    const contenido = fs.readFileSync(ruta, "utf-8");
    return JSON.parse(contenido);
  } catch {
    return null;
  }
}

// ============================================================
// GUARDAR
// ============================================================

export function guardarPlanilla(
  planilla: PlanillaGuardada
): void {
  asegurarCarpeta();

  fs.writeFileSync(
    rutaPlanilla(planilla.id),
    JSON.stringify(planilla, null, 2),
    "utf-8"
  );
}

// ============================================================
// GENERAR ID
// ============================================================

export function generarId(
  nombreEmpresa: string,
  periodo: string
): string {
  asegurarCarpeta();

  const base = `${nombreEmpresa}_${periodo.replace("-", "_")}`;

  // Contar cuántas planillas ya existen con ese prefijo
  const existentes = fs
    .readdirSync(CARPETA)
    .filter(
      (nombre) =>
        nombre.startsWith(base) && nombre.endsWith(".json")
    );

  const siguiente = String(existentes.length + 1).padStart(4, "0");

  return `${base}_${siguiente}`;
}

// ============================================================
// ACTUALIZAR EMPLEADO
// ============================================================

export function actualizarEmpleado(
  id: string,
  indice: number,
  campo: keyof EmpleadoSIPE,
  valor: unknown
): PlanillaGuardada | null {
  const planilla = obtenerPlanilla(id);

  if (!planilla) return null;
  if (indice < 0 || indice >= planilla.empleados.length) {
    return null;
  }

  // Actualizar el campo
  (planilla.empleados[indice] as any)[campo] = valor;

  guardarPlanilla(planilla);
  return planilla;
}

// ============================================================
// ACTUALIZAR ERRORES (tras revalidar)
// ============================================================

export function reemplazarErrores(
  id: string,
  errores: ErrorValidacion[],
  estado: EstadoPlanilla
): PlanillaGuardada | null {
  const planilla = obtenerPlanilla(id);
  if (!planilla) return null;

  planilla.errores = errores;
  planilla.totalErrores = errores.length;
  planilla.estado = estado;

  guardarPlanilla(planilla);
  return planilla;
}

// ============================================================
// ACTUALIZAR VERIFICACIÓN CSS (tras recalcular)
// ============================================================

export function actualizarVerificacionCSS(
  id: string,
  verificaciones: VerificacionCalculo[],
  totalAnomalias: number
): PlanillaGuardada | null {
  const planilla = obtenerPlanilla(id);
  if (!planilla) return null;

  planilla.verificacionCSS = verificaciones;
  planilla.totalAnomalias = totalAnomalias;

  guardarPlanilla(planilla);
  return planilla;
}
// ============================================================
// ELIMINAR
// ============================================================

export function eliminarPlanilla(id: string): boolean {
  asegurarCarpeta();

  if (!esIdValido(id)) {
    return false;
  }

  const ruta = rutaPlanilla(id);

  if (!fs.existsSync(ruta)) {
    return false;
  }

  fs.unlinkSync(ruta);
  return true;
}