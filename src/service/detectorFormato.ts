// ============================================================
// detectorFormato.ts
// ============================================================
//
// Decide qué tipo de archivo es una planilla leyendo su
// CONTENIDO (firma de bytes), no solo lo que dice el cliente.
//
// El `mimetype` de Multer lo envía el navegador y se puede
// falsificar (un .exe renombrado a .csv con type=text/csv
// pasaba el filtro). La extensión también se puede cambiar.
// Por eso se exige que la extensión y el contenido coincidan.
// ============================================================

import { ErrorProcesamiento } from "./errores";

export type FormatoPlanilla = "pdf" | "xlsx" | "xls" | "csv";

const FIRMA_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK..  (XLSX)
const FIRMA_OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // XLS 97-2003
const FIRMA_PDF = Buffer.from("%PDF-", "latin1");

/** Qué contenido se acepta para cada extensión. */
const CONTENIDO_PERMITIDO: Record<string, FormatoPlanilla[]> = {
  pdf: ["pdf"],
  xlsx: ["xlsx"],
  // Algunos sistemas exportan "xls" que en realidad es texto delimitado.
  xls: ["xls", "csv"],
  csv: ["csv"],
  txt: ["csv"]
};

export const EXTENSIONES_ADMITIDAS = Object.keys(CONTENIDO_PERMITIDO);

function extensionDe(nombreArchivo: string): string {
  const partes = nombreArchivo.toLowerCase().split(".");
  return partes.length > 1 ? partes.pop()! : "";
}

function esTextoPlano(buffer: Buffer): boolean {
  const muestra = buffer.subarray(0, 64 * 1024);

  // Un archivo de texto no contiene bytes nulos.
  if (muestra.includes(0x00)) return false;

  // Debe ser UTF-8 válido (con o sin BOM) o texto latino simple.
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(muestra);
    return true;
  } catch {
    // Si el corte cayó a mitad de un carácter multibyte, o el
    // archivo viene en Windows-1252 (común en Excel en español),
    // se acepta si casi todo son caracteres imprimibles.
    let noImprimibles = 0;
    for (const byte of muestra) {
      if (byte < 0x09 || (byte > 0x0d && byte < 0x20) || byte === 0x7f) {
        noImprimibles++;
      }
    }
    return noImprimibles / Math.max(muestra.length, 1) < 0.01;
  }
}

/** Identifica el contenido real del archivo por su firma. */
export function detectarContenido(buffer: Buffer): FormatoPlanilla | null {
  // La especificación PDF permite basura antes de %PDF- (hasta 1 KB).
  if (buffer.subarray(0, 1024).includes(FIRMA_PDF)) return "pdf";

  if (buffer.subarray(0, 4).equals(FIRMA_ZIP)) {
    // Un ZIP puede ser .docx, .jar, etc. Un XLSX siempre contiene
    // la entrada xl/workbook.xml (los nombres no van comprimidos).
    return buffer.includes(Buffer.from("xl/workbook", "latin1")) ? "xlsx" : null;
  }

  if (buffer.subarray(0, 8).equals(FIRMA_OLE)) return "xls";

  if (esTextoPlano(buffer)) return "csv";

  return null;
}

/**
 * Devuelve el formato con el que se debe procesar el archivo
 * o lanza ErrorProcesamiento si no es admitido o no coincide.
 */
export function detectarFormato(
  buffer: Buffer,
  nombreArchivo: string
): FormatoPlanilla {
  if (!buffer || buffer.length === 0) {
    throw new ErrorProcesamiento(
      "ARCHIVO_VACIO",
      "El archivo está vacío.",
      400
    );
  }

  const extension = extensionDe(nombreArchivo);
  const permitidos = CONTENIDO_PERMITIDO[extension];

  if (!permitidos) {
    throw new ErrorProcesamiento(
      "FORMATO_NO_ADMITIDO",
      "Formato de archivo no permitido. Solo se permiten PDF, CSV, XLS y XLSX.",
      415
    );
  }

  const contenido = detectarContenido(buffer);

  if (!contenido || !permitidos.includes(contenido)) {
    throw new ErrorProcesamiento(
      "CONTENIDO_NO_COINCIDE",
      `El contenido del archivo no corresponde a un archivo .${extension} válido.`,
      415
    );
  }

  return contenido;
}
