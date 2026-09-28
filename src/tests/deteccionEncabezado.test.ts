import test from "node:test";
import assert from "node:assert/strict";

import { detectarFilaEncabezado } from "../service/normalizador";

// ============================================================
// DETECCIÓN DE LA FILA DE ENCABEZADO
// ============================================================
//
// Casos reales de los archivos de prueba que antes rompían la
// detección (tomaba la primera fila con la palabra "cédula" o
// "nombre", fuera un dato o un título).

test("encabezado en la primera fila (CSV español)", () => {
  const filas = [
    ["Tipo de Documento", "Número de Documento", "Nombre", "Apellido", "Sueldo"],
    ["Cédula", "8-123-4567", "JUAN", "PEREZ", "1500"]
  ];
  assert.equal(detectarFilaEncabezado(filas), 0);
});

test("encabezado en INGLÉS no se confunde con la primera fila de datos", () => {
  // Antes devolvía 1 (la fila de datos contiene el valor "Cédula").
  const filas = [
    ["Doc_Type", "Doc_Number", "SSN", "First_Name", "Last_Name", "Base_Salary"],
    ["Cédula", "9-90-9675", "600133890", "ANA", "HERRERA", "2395.98"]
  ];
  assert.equal(detectarFilaEncabezado(filas), 0);
});

test("salta la fila de TÍTULO aunque mencione 'nombre completo'", () => {
  // Antes devolvía 0 (el título contiene "nombre completo").
  const filas = [
    ["Planilla Contable Tradicional (nombre completo, columna extra 'Cargo')", "", "", "", "", ""],
    ["No.", "Cédula/Documento", "Tipo Doc.", "Nombre Completo", "Cargo", "Salario Mensual"],
    ["1", "9-90-9675", "Cédula", "ANA HERRERA", "ANALISTA", "2395.98"]
  ];
  assert.equal(detectarFilaEncabezado(filas), 1);
});

test("encabezado abreviado en español", () => {
  const filas = [
    ["Planilla Resumida (abreviaturas)", "", "", "", ""],
    ["TipoDoc", "NumDoc", "NSS", "Nombres", "SueldoBase"],
    ["Cédula", "9-90-9675", "600133890", "ANA", "2395.98"]
  ];
  assert.equal(detectarFilaEncabezado(filas), 1);
});

test("sin un encabezado claro, usa la primera fila", () => {
  const filas = [
    ["a", "b"],
    ["c", "d"]
  ];
  assert.equal(detectarFilaEncabezado(filas), 0);
});
