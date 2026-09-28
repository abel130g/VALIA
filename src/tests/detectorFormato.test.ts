import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";

import { detectarContenido, detectarFormato } from "../service/detectorFormato";
import { ErrorProcesamiento } from "../service/errores";

function xlsxReal(): Buffer {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    libro,
    XLSX.utils.aoa_to_sheet([["CEDULA", "SALARIO"], ["8-123-4567", 1500]]),
    "Hoja1"
  );
  return XLSX.write(libro, { type: "buffer", bookType: "xlsx" });
}

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "latin1");
const CSV = Buffer.from("﻿CÉDULA,NOMBRE,SALARIO\n8-123-4567,José Núñez,\"1,500.00\"\n", "utf-8");
const EXE = Buffer.concat([Buffer.from("MZ"), Buffer.from([0x90, 0x00, 0x03, 0x00]), Buffer.from("binario")]);
const DOCX_ZIP = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from("....word/document.xml....", "latin1")
]);

function codigoDe(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorProcesamiento) return error.codigo;
    throw error;
  }
  return undefined;
}

test("detecta el contenido real por firma de bytes", () => {
  assert.equal(detectarContenido(PDF), "pdf");
  assert.equal(detectarContenido(xlsxReal()), "xlsx");
  assert.equal(detectarContenido(CSV), "csv");
  assert.equal(detectarContenido(EXE), null);
  assert.equal(detectarContenido(DOCX_ZIP), null);
});

test("enruta cada formato admitido", () => {
  assert.equal(detectarFormato(PDF, "planilla.pdf"), "pdf");
  assert.equal(detectarFormato(xlsxReal(), "Planilla.XLSX"), "xlsx");
  assert.equal(detectarFormato(CSV, "planilla.csv"), "csv");
  // "xls" exportado como texto por algunos sistemas contables
  assert.equal(detectarFormato(CSV, "planilla.xls"), "csv");
});

test("acepta CSV en Windows-1252 (común al guardar desde Excel en español)", () => {
  const latin1 = Buffer.from("CÉDULA;NOMBRE\n8-1-1;MUÑOZ\n", "latin1");
  assert.equal(detectarFormato(latin1, "planilla.csv"), "csv");
});

test("rechaza un ejecutable renombrado a .csv", () => {
  assert.equal(codigoDe(() => detectarFormato(EXE, "planilla.csv")), "CONTENIDO_NO_COINCIDE");
});

test("rechaza un PDF renombrado a .xlsx y un .docx renombrado a .xlsx", () => {
  assert.equal(codigoDe(() => detectarFormato(PDF, "planilla.xlsx")), "CONTENIDO_NO_COINCIDE");
  assert.equal(codigoDe(() => detectarFormato(DOCX_ZIP, "planilla.xlsx")), "CONTENIDO_NO_COINCIDE");
});

test("rechaza extensiones no admitidas y archivos vacíos", () => {
  assert.equal(codigoDe(() => detectarFormato(PDF, "planilla.exe")), "FORMATO_NO_ADMITIDO");
  assert.equal(codigoDe(() => detectarFormato(CSV, "planilla")), "FORMATO_NO_ADMITIDO");
  assert.equal(codigoDe(() => detectarFormato(Buffer.alloc(0), "planilla.csv")), "ARCHIVO_VACIO");
});

test("los errores traen el código HTTP correcto", () => {
  try {
    detectarFormato(EXE, "planilla.csv");
    assert.fail("debió lanzar");
  } catch (error) {
    assert.ok(error instanceof ErrorProcesamiento);
    assert.equal(error.httpStatus, 415);
  }
});
