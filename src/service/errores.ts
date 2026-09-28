// ============================================================
// errores.ts
// ============================================================
//
// Error de negocio del flujo de procesamiento. Lleva el código
// HTTP que debe devolver la API y un mensaje apto para el
// usuario final (sin detalles internos).
// ============================================================

export type CodigoErrorProcesamiento =
  | "ARCHIVO_VACIO"
  | "FORMATO_NO_ADMITIDO"
  | "CONTENIDO_NO_COINCIDE"
  | "SIN_ENCABEZADOS"
  | "SIN_DATOS"
  | "NO_ES_PLANILLA"
  | "SIN_EMPLEADOS"
  | "DEMASIADAS_FILAS"
  | "ARCHIVO_ILEGIBLE";

export class ErrorProcesamiento extends Error {
  constructor(
    public readonly codigo: CodigoErrorProcesamiento,
    mensajeUsuario: string,
    public readonly httpStatus: number,
    public readonly detalles?: unknown
  ) {
    super(mensajeUsuario);
    this.name = "ErrorProcesamiento";
  }
}
