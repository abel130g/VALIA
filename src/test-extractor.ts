import "dotenv/config";
import { readFile } from "node:fs/promises";
import { writeFile } from "node:fs/promises";

import {
  extraerInformacion
} from "./service/extractor";

import {
  mapearColumnasConGemini,
  extraerPDFConGemini
} from "./service/geminiMapper";

import {
  normalizarFilas
} from "./service/normalizador";

import {
  generarExcelSIPE
} from "./service/generarexcel";


async function main() {

  // =========================================
  // CAMBIA AQUÍ EL ARCHIVO DE PRUEBA
  // =========================================

  const archivo =
    "planilla-enero-2022.pdf";

  console.log("\n=================================");
  console.log("       VALIA - PROTOTIPO");
  console.log("=================================\n");

  console.log(
    "Archivo:",
    archivo
  );

  // =========================================
  // LEER ARCHIVO
  // =========================================

  const buffer =
    await readFile(archivo);

  // =========================================
  // EXTRACCIÓN
  // =========================================

  console.log("\n[1] Extrayendo información...");

  const documento =
    await extraerInformacion(
      buffer,
      archivo
    );

  console.log(
    "Tipo:",
    documento.tipo
  );

  // =========================================
  // PDF
  // =========================================

  if (
    documento.tipo === "pdf"
  ) {

    console.log(
      "\n[2] Enviando PDF a Gemini..."
    );

    const empleados =
      await extraerPDFConGemini(
        documento.texto || ""
      );

    console.log(
      "\nEmpleados extraídos:"
    );

    console.log(
      JSON.stringify(
        empleados,
        null,
        2
      )
    );

    console.log(
      "\n[3] Generando Excel SIPE..."
    );

    const excel =
      generarExcelSIPE(
        empleados
      );

    await writeFile(
      "planilla_sipe.xlsx",
      excel
    );

    console.log(
      "\nExcel generado:"
    );

    console.log(
      "planilla_sipe.xlsx"
    );

    return;
  }

  // =========================================
  // EXCEL / CSV
  // =========================================

  if (
    !documento.hojas ||
    documento.hojas.length === 0
  ) {

    throw new Error(
      "No se encontraron hojas."
    );
  }

  const hoja =
    documento.hojas[0];

  const filas =
    hoja.filas;

  // =========================================
  // DETECTAR ENCABEZADO
  // =========================================

  const indiceEncabezado =
    filas.findIndex(
      (fila) => {

        const texto =
          fila
            .map((x) => String(x))
            .join(" ")
            .toUpperCase();

        return (
          texto.includes("CEDULA") ||
          texto.includes("CÉDULA") ||
          texto.includes("DOCUMENTO")
        );
      }
    );

  if (
    indiceEncabezado === -1
  ) {

    throw new Error(
      "No se pudo detectar la fila de encabezados."
    );
  }

  console.log(
    "\n[2] Encabezado detectado en fila:",
    indiceEncabezado + 1
  );

  const tabla =
    filas.slice(indiceEncabezado);

  const encabezados =
    tabla[0].map(
      (x) => String(x).trim()
    );

  console.log(
    "\nEncabezados:"
  );

  console.log(
    JSON.stringify(
      encabezados,
      null,
      2
    )
  );

  // =========================================
  // GEMINI
  // =========================================

  console.log(
    "\n[3] Analizando estructura con Gemini..."
  );

  const mapeo =
    await mapearColumnasConGemini(
      encabezados
    );

  console.log(
    "\nMapeo SIPE:"
  );

  console.log(
    JSON.stringify(
      mapeo,
      null,
      2
    )
  );

  // =========================================
  // NORMALIZACIÓN
  // =========================================

  console.log(
    "\n[4] Normalizando empleados..."
  );

  const normalizados =
    normalizarFilas(
      tabla,
      mapeo
    );

  console.log(
    "\nEmpleados normalizados:"
  );

  console.log(
    JSON.stringify(
      normalizados,
      null,
      2
    )
  );

  const empleados =
    normalizados.map((n) => n.empleado);

  // =========================================
  // GENERAR EXCEL
  // =========================================

  console.log(
    "\n[5] Generando Excel SIPE..."
  );

  const excel =
    generarExcelSIPE(
      empleados
    );

  await writeFile(
    "planilla_sipe.xlsx",
    excel
  );

  console.log(
    "\n================================="
  );

  console.log(
    " PROCESO COMPLETADO"
  );

  console.log(
    "================================="
  );

  console.log(
    "\nArchivo generado:"
  );

  console.log(
    "planilla_sipe.xlsx"
  );
}


main().catch(
  (error) => {

    console.error(
      "\nERROR EN VALIA:"
    );

    console.error(
      error
    );

    process.exit(1);
  }
);