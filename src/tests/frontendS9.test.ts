/** Pruebas Sprint 9 · Frontend: duplicidad, confirmación de empresa/período y paginación del panel. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const Dup = require("../../public/duplicados.js");
const leer = (f: string) => fs.readFileSync(path.resolve(__dirname, "../../public", f), "utf8");

const lista = [
  { id: "1", nombreArchivo: "Nov.pdf", periodo: "2026-11", estado: "pendiente", fechaCarga: "2026-11-02" },
  { id: "2", nombreArchivo: "Oct.pdf", periodo: "2026-10", estado: "completada", fechaCarga: "2026-10-02" },
  { id: "3", nombreArchivo: "Sep.pdf", periodo: "2026-09", estado: "rechazada", fechaCarga: "2026-09-02" },
];
const buscar = (nombre: string, periodo: string, tipo = "ORDINARIA") => Dup.buscarCoincidencias(lista, { nombre, periodo, tipo });

test("FE-S9-01 detecta mismo nombre y mismo período con otro nombre o formato", () => {
  assert.equal(buscar("NOV.PDF", "2026-11").mismoNombre.id, "1");
  assert.equal(buscar("Nov_final.xlsx", "2026-11").mismoPeriodo.id, "1");
});

test("FE-S9-02 no alerta con otro período, complementaria o planilla rechazada", () => {
  assert.equal(buscar("x.csv", "2026-08").mismoPeriodo, null);
  assert.equal(buscar("x.csv", "2026-11", "COMPLEMENTARIA").mismoPeriodo, null);
  assert.equal(buscar("x.csv", "2026-09").mismoPeriodo, null);
});

test("FE-S9-03 solo el posible duplicado con planilla existente permite reemplazar", () => {
  assert.equal(Dup.interpretar409({ codigo: "ARCHIVO_IDENTICO", planillaExistente: { id: "1" } }).puedeReemplazar, false);
  assert.equal(Dup.interpretar409({ codigo: "POSIBLE_DUPLICADO", planillaExistente: { id: "1" } }).puedeReemplazar, true);
  assert.equal(Dup.interpretar409({ codigo: "POSIBLE_DUPLICADO" }).puedeReemplazar, false);
  assert.equal(Dup.interpretar409({ codigo: "INTEGRIDAD_ALTERADA" }), null);
  assert.equal(Dup.interpretar409(null), null);
});

test("FE-S9-04 la carga exige período confirmado y pide decisión antes de enviar", () => {
  const html = leer("index.html");
  for (const id of ["dato-empresa", "dato-mes", "dato-anio", "dato-tipo", "dato-confirmado", "aviso-duplicado"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  const js = leer("app.js");
  assert.ok(js.indexOf("await confirmarCarga(archivo)") < js.indexOf("await enviar(archivo, campos)"));
  assert.match(js, /const falta = faltaDeclarar\(\)/);
});

test("FE-S9-05 el panel pagina y no muestra SIN_EMPRESA", () => {
  assert.match(leer("dashboard.html"), /id="paginacion"/);
  assert.match(leer("dashboard.js"), /POR_PAGINA/);
  assert.equal(Dup.nombreEmpresa("SIN_EMPRESA"), "Empresa no identificada");
});
