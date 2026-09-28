import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";

import { normalizarCodificacionCSV, ajustarMapeoNombreCompleto, esFilaDeTotales, inferirTipoDocumento } from "../service/planillaService";
import { detectarNombreEmpresa, normalizarFilas } from "../service/normalizador";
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
  assert.equal(inferirTipoDocumento("N-8-123-456"), "Naturalizado (N)");
  assert.equal(inferirTipoDocumento("PE-5-614"), "Panameño en el Extranjero (PE)");
  assert.equal(inferirTipoDocumento("pe-5-614"), "Panameño en el Extranjero (PE)");
});

test("no adivina pasaportes ni formatos desconocidos", () => {
  assert.equal(inferirTipoDocumento("A12345678"), null);
  assert.equal(inferirTipoDocumento("CEDULA-MALA"), null);
  assert.equal(inferirTipoDocumento(""), null);
});
