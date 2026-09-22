import * as XLSX from "xlsx";
import { PDFParse } from "pdf-parse";

export type Fila = unknown[];

export interface DocumentoExtraido {
  archivo: string;
  tipo: "excel" | "pdf";
  hojas?: {
    nombre: string;
    filas: Fila[];
  }[];
  texto?: string;
}

export async function extraerInformacion(
  buffer: Buffer,
  nombreArchivo: string
): Promise<DocumentoExtraido> {

  const extension = nombreArchivo
    .toLowerCase()
    .split(".")
    .pop();

  // ==========================
  // PDF
  // ==========================

  if (extension === "pdf") {

    const parser = new PDFParse({
      data: buffer
    });

    const resultado = await parser.getText();

    await parser.destroy();

    return {
      archivo: nombreArchivo,
      tipo: "pdf",
      texto: resultado.text
    };
  }

  // ==========================
  // CSV / XLS / XLSX
  // ==========================

  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: false,
    raw: true
  });

  const hojas = workbook.SheetNames.map((nombreHoja) => {

    const hoja = workbook.Sheets[nombreHoja];

    const filas = XLSX.utils.sheet_to_json(hoja, {
      header: 1,
      raw: true,
      defval: ""
    }) as unknown[][];

    return {
      nombre: nombreHoja,
      filas
    };
  });

  return {
    archivo: nombreArchivo,
    tipo: "excel",
    hojas
  };
}
