import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";

import { normalizarCodificacionCSV, ajustarMapeoNombreCompleto, esFilaDeTotales, inferirTipoDocumento, procesarArchivo, problemasDePlanilla } from "../service/planillaService";
import { buscarPeriodo, detectarNombreEmpresa, detectarPeriodo, normalizarFilas } from "../service/normalizador";
import { validarPeriodoExtraido } from "../service/geminiMapper";
import type { MapeoSIPE } from "../service/geminiMapper";

function primeraFila(buffer: Buffer): unknown[] {
  const libro = XLSX.read(buffer, { type: "buffer", raw: true });
  const hoja = libro.Sheets[libro.SheetNames[0]];
  return (XLSX.utils.sheet_to_json(hoja, { header: 1 }) as unknown[][])[1];
}

const CONTENIDO = "Tipo de Documento,Número de Documento,Nombre\nCédula,8-123-4567,MUÑOZ\n";

test("CSV UTF-8 SIN BOM conserva las tildes (antes: 'CÃ©dula')", () => {
  const buffer = normalizarCodificacionCSV(Buffer.from(CONTENIDO, "utf-8"));
  assert.deepEqual(primeraFila(buffer), ["Cédula", "8-123-4567", "MUÑOZ"]);
});

test("CSV UTF-8 CON BOM no duplica el BOM", () => {
  const original = Buffer.from("﻿" + CONTENIDO, "utf-8");
  const buffer = normalizarCodificacionCSV(original);
  assert.deepEqual(buffer, original);
  assert.deepEqual(primeraFila(buffer), ["Cédula", "8-123-4567", "MUÑOZ"]);
});

test("CSV en Windows-1252 (Excel en español) se lee bien", () => {
  const buffer = normalizarCodificacionCSV(Buffer.from(CONTENIDO, "latin1"));
  assert.deepEqual(primeraFila(buffer), ["Cédula", "8-123-4567", "MUÑOZ"]);
});

// ------------------------------------------------------------
// Casos detectados con planilla_css.csv y Gemini real
// ------------------------------------------------------------

test("una columna de nombre completo asignada a nombre y apellido se separa", () => {
  const col = "NOMBRE COMPLETO DEL TRABAJADOR";
  const mapeo = ajustarMapeoNombreCompleto({
    nombre: col,
    apellido: col,
    nombreCompleto: null,
    numeroDocumento: "CEDULA",
    sueldo: "SALARIO"
  } as unknown as MapeoSIPE);

  assert.equal(mapeo.nombre, null);
  assert.equal(mapeo.apellido, null);
  assert.equal(mapeo.nombreCompleto, col);

  const [empleado] = normalizarFilas(
    [["CEDULA", col, "SALARIO"], ["8-123-4567", "Juan Carlos Pérez Rodríguez", "1,800.00"]],
    mapeo
  );
  assert.equal(empleado.empleado.nombre, "Juan Carlos");
  assert.equal(empleado.empleado.apellido, "Pérez Rodríguez");
});

test("columnas separadas de nombre y apellido no se tocan", () => {
  const mapeo = { nombre: "Nombre", apellido: "Apellido", nombreCompleto: null } as unknown as MapeoSIPE;
  assert.deepEqual(ajustarMapeoNombreCompleto(mapeo), mapeo);
});

test("reconoce filas de totales y subtotales", () => {
  assert.ok(esFilaDeTotales(["", "", "", "", "TOTALES", "10,850.00"]));
  assert.ok(esFilaDeTotales(["Total general", 5000]));
  assert.ok(esFilaDeTotales(["SUBTOTAL", 100]));
  assert.ok(!esFilaDeTotales(["8-123-4567", "Totalmente Pérez", 1800]));
  assert.ok(!esFilaDeTotales(["8-123-4567", "Juan Pérez", 1800]));
});

test("la empresa se toma del valor, no de la etiqueta 'RAZON SOCIAL:'", () => {
  const filas = [
    ["RAZON SOCIAL / EMPLEADOR:", "Comercial Ejemplo, S.A.", ""],
    ["PERIODO (MES/AÑO):", "Septiembre 2026", ""],
    ["No.", "CEDULA", "NOMBRE"]
  ];
  assert.equal(detectarNombreEmpresa(filas, 2), "COMERCIAL_EJEMPLO_S_A");
});

test("deduce el tipo de documento con los formatos de 'Información del Sistema'", () => {
  assert.equal(inferirTipoDocumento("8-123-4567"), "Cédula");
  assert.equal(inferirTipoDocumento("E-8-12345"), "Cédula de Extranjero (E)");
  assert.equal(inferirTipoDocumento("N-8-456789"), "Naturalizado (N)");
  assert.equal(inferirTipoDocumento("PE-5-614"), "Panameño en el Extranjero (PE)");
  assert.equal(inferirTipoDocumento("pe-5-614"), "Panameño en el Extranjero (PE)");
});

test("no adivina pasaportes ni formatos desconocidos", () => {
  assert.equal(inferirTipoDocumento("A12345678"), null);
  assert.equal(inferirTipoDocumento("CEDULA-MALA"), null);
  assert.equal(inferirTipoDocumento(""), null);
});

// ------------------------------------------------------------
// PB-19: cuota patronal declarada y período del documento
// ------------------------------------------------------------
//
// Sin red ni clave real (mismo patrón que descargasEventos.test.ts):
// se simula el modelo de Gemini. Si la solicitud lleva el PDF
// (inlineData) responde la extracción; si no, el mapeo de columnas.
// Así el CI nunca llama a Gemini real.
process.env.GEMINI_API_KEY = "clave-falsa-para-pruebas";
const { GoogleGenerativeAI } = require("@google/generative-ai");

type Parte = string | { inlineData?: unknown };

function simularGemini(
  t: { mock: { method: Function } },
  respuestaPDF: unknown,
  mapeo: Record<string, string> = {}
): Parte[][] {
  const llamadas: Parte[][] = [];
  t.mock.method(GoogleGenerativeAI.prototype, "getGenerativeModel", () => ({
    generateContent: async (partes: Parte[]) => {
      llamadas.push(partes);
      const esPDF = partes.some((p) => typeof p === "object" && !!p.inlineData);
      const json = JSON.stringify(esPDF ? respuestaPDF : mapeo);
      return { response: { candidates: [], text: () => json } };
    }
  }));
  return llamadas;
}

const PDF_FALSO = Buffer.from("%PDF-1.4\n% planilla de prueba\n", "latin1");

function trabajadorPDF(cambios: Record<string, string | null> = {}) {
  return {
    tipoDocumento: "Cédula",
    numeroDocumento: "8-123-4567",
    numeroSeguroSocial: "812345678",
    nombre: "ANA",
    apellido: "PEREZ",
    sueldo: "1000.00",
    cuotaSeguroSocial: "97.50",
    seguroEducativo: "12.50",
    cuotaPatronal: "142.50",
    ...cambios
  };
}

test("PDF: toma el período del documento y la cuota patronal de cada fila", async (t) => {
  const llamadas = simularGemini(t, {
    esPlanilla: true,
    periodo: "2027-03",
    paginasProcesadas: 1,
    trabajadores: [trabajadorPDF(), trabajadorPDF({ numeroDocumento: "8-765-4321", cuotaPatronal: null })],
    errores: []
  });

  const r = await procesarArchivo(PDF_FALSO, "planilla.pdf");

  assert.equal(r.formato, "pdf");
  assert.equal(r.periodo, "2027-03");
  assert.equal(r.periodoDetectado, "2027-03");
  assert.deepEqual(r.declarados[0], { seguroSocial: 97.5, seguroEducativo: 12.5, cuotaPatronal: 142.5 });
  assert.equal(r.declarados[1].cuotaPatronal, null);
  assert.deepEqual(problemasDePlanilla(r), []);

  // El prompt pide la patronal en su propio campo y el período.
  const prompt = String(llamadas[0][0]);
  assert.match(prompt, /cuotaPatronal/);
  assert.match(prompt, /PERÍODO DE LA PLANILLA/);
});

test("PDF sin período: queda vacío y se reporta, no se usa el mes actual", async (t) => {
  simularGemini(t, {
    esPlanilla: true,
    periodo: null,
    paginasProcesadas: 1,
    trabajadores: [trabajadorPDF()],
    errores: []
  });

  const r = await procesarArchivo(PDF_FALSO, "planilla.pdf");

  assert.equal(r.periodo, "");
  assert.equal(r.periodoDetectado, null);
  const problemas = problemasDePlanilla(r);
  assert.equal(problemas.length, 1);
  assert.equal(problemas[0].campo, "periodo");
});

test("PDF: un período mal formado del modelo se descarta", async (t) => {
  simularGemini(t, {
    esPlanilla: true,
    periodo: "Marzo 2027",
    paginasProcesadas: 1,
    trabajadores: [trabajadorPDF()],
    errores: []
  });
  const r = await procesarArchivo(PDF_FALSO, "planilla.pdf");
  assert.equal(r.periodoDetectado, null);
  assert.equal(r.periodo, "");
});

test("validarPeriodoExtraido solo acepta AAAA-MM", () => {
  assert.equal(validarPeriodoExtraido("2029-03"), "2029-03");
  assert.equal(validarPeriodoExtraido(" 2029-03 "), "2029-03");
  for (const v of [null, "", "2029-3", "2029-13", "03/2029", 202903]) {
    assert.equal(validarPeriodoExtraido(v), null, String(v));
  }
});

test("problemasDePlanilla: el 'Sin período' que vuelve de la base también se reporta", () => {
  assert.equal(problemasDePlanilla({ periodo: "Sin período" }).length, 1);
  assert.equal(problemasDePlanilla({ periodo: "2026-11" }).length, 0);
});

test("CSV: lee la columna de cuota patronal y el período escrito en el archivo", async (t) => {
  simularGemini(t, null, {
    tipoDocumento: "Tipo de Documento",
    numeroDocumento: "Cédula",
    numeroSeguroSocial: "Número de Seguro Social",
    nombre: "Nombre",
    apellido: "Apellido",
    sueldo: "Sueldo",
    cuotaSeguroSocial: "Cuota Obrera CSS",
    seguroEducativo: "Seguro Educativo",
    cuotaPatronal: "Cuota Patronal CSS"
  });

  const csv =
    "Planilla de marzo 2027,,,,,,,,\n" +
    "Tipo de Documento,Cédula,Número de Seguro Social,Nombre,Apellido,Sueldo,Cuota Obrera CSS,Seguro Educativo,Cuota Patronal CSS\n" +
    "Cédula,8-123-4567,812345678,Ana,Pérez,1000.00,97.50,12.50,142.50\n" +
    "Cédula,8-234-5678,823456789,Luis,Gómez,1000.00,97.50,12.50,\n";

  const r = await procesarArchivo(Buffer.from(csv, "utf-8"), "planilla.csv");

  assert.equal(r.periodo, "2027-03");
  assert.equal(r.periodoDetectado, "2027-03");
  assert.equal(r.declarados.length, 2);
  assert.equal(r.declarados[0].cuotaPatronal, 142.5);
  assert.equal(r.declarados[1].cuotaPatronal, null);
});

test("CSV sin período: conserva el mes actual para mostrar, pero no lo usa para la tasa", () => {
  const filas = [["Tipo de Documento", "Cédula", "Nombre"]];
  assert.equal(buscarPeriodo(filas, 0), null);
  assert.match(detectarPeriodo(filas, 0), /^\d{4}-\d{2}$/);
});
