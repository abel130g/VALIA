import type { NextFunction, Request, Response } from "express";
import {
  calcularSha256, compararHuellas, esUuid, leerOriginal, EstadoIntegridad,
} from "./huella";
import {
  obtenerDatosIntegridad, guardarEstadoIntegridad, registrarEventoIntegridad,
} from "../repositories/integridadRepository";

export interface ResultadoIntegridad {
  estado: EstadoIntegridad;
  verificadaEn: string;
}

/** Forma que espera el frontend. undefined si no aplica (campo omitido). */
export function armarIntegridad(
  estado: string | null | undefined,
  fecha: Date | string | null | undefined
): ResultadoIntegridad | undefined {
  if (estado !== "VERIFICADA" && estado !== "ALTERADA") return undefined;
  return {
    estado,
    verificadaEn: fecha ? new Date(fecha).toISOString() : new Date().toISOString(),
  };
}

/** Recalcula la huella del original, guarda el resultado y registra el cambio. */
export async function verificarIntegridadPlanilla(
  planillaId: string,
  organizacionId: string
): Promise<ResultadoIntegridad | null> {
  if (!esUuid(planillaId)) return null;

  const d = await obtenerDatosIntegridad(planillaId, organizacionId);
  if (!d || !d.hash_original || !d.ruta_archivo) return null;

  const original = await leerOriginal(d.ruta_archivo);
  const actual = original ? calcularSha256(original) : null;
  // Archivo registrado que ya no existe: se trata como alterado
  const estado: EstadoIntegridad =
    (original ? compararHuellas(d.hash_original, actual) : null) ?? "ALTERADA";

  const verificadaEn = await guardarEstadoIntegridad(planillaId, estado);

  if (estado !== d.estado_integridad) {
    await registrarEventoIntegridad(planillaId, organizacionId, estado, {
      esperado: d.hash_original.slice(0, 8),
      obtenido: actual ? actual.slice(0, 8) : null,
      motivo: original ? undefined : "archivo_no_disponible",
    });
  }
  return { estado, verificadaEn };
}

/** Se llama justo después de guardar una planilla nueva. */
export async function marcarVerificadaInicial(
  planillaId: string,
  organizacionId: string,
  hash: string
): Promise<void> {
  await guardarEstadoIntegridad(planillaId, "VERIFICADA");
  await registrarEventoIntegridad(planillaId, organizacionId, "VERIFICADA", {
    esperado: hash.slice(0, 8),
    obtenido: hash.slice(0, 8),
  });
}

/** Middleware: rechaza con 409 si la planilla está alterada. */
export function bloquearSiAlterada(accion: string) {
  return async (req: Request<any>, res: Response, next: NextFunction) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const r = await verificarIntegridadPlanilla(id, req.sesion!.organizacionId);
      if (r?.estado === "ALTERADA") {
        return res.status(409).json({
          exitoso: false,
          codigo: "INTEGRIDAD_ALTERADA",
          mensaje: `No se puede ${accion}: se detectó una alteración en el archivo original.`,
        });
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}