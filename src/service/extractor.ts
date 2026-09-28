import * as XLSX from "xlsx";

// Usamos require en lugar de import para evitar la dependencia de @types/pdf2json
const PDFParser = require("pdf2json");

export type Fila = unknown[];

export interface DocumentoExtraido {
  archivo: string;
  tipo: "excel" | "pdf";
  hojas?: {
    nombre: string;
    filas: Fila[];
  }[];
  texto?: string;
  buffer?: Buffer;
}

export async function extraerInformacion(
  buffer: Buffer,
  nombreArchivo: string
): Promise<DocumentoExtraido> {
  const extension = nombreArchivo.toLowerCase().split(".").pop();

  // ==========================
  // PROCESAMIENTO DE PDF REAL
  // ==========================
  if (extension === "pdf") {
    return new Promise((resolve, reject) => {
      // Usamos null como contexto para evitar el error de 'this', y 1 para modo texto
      const pdfParser = new PDFParser(null, 1);

      pdfParser.on("pdfParser_dataError", (errData: any) => {
        // Aunque pdf2json falle, devolvemos el buffer para que
        // Gemini intente leer el PDF directamente.
        resolve({
          archivo: nombreArchivo,
          tipo: "pdf",
          texto: "",
          buffer
        });
      });

      pdfParser.on("pdfParser_dataReady", () => {
        // Extrae todo el texto real de las páginas
        const rawText = pdfParser.getRawTextContent();

        resolve({
          archivo: nombreArchivo,
          tipo: "pdf",
          texto: rawText || "",
          buffer
        });
      });

      // Ejecuta la lectura del buffer
      pdfParser.parseBuffer(buffer);
    });
  }

  // ==========================
  // PROCESAMIENTO DE EXCEL / CSV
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
      range: 0,
      blankrows: true,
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