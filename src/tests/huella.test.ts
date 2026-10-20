import test from "node:test";
import assert from "node:assert/strict";
import { calcularSha256, compararHuellas } from "../service/huella";

test("huellas iguales: VERIFICADA", () => {
  const h = calcularSha256(Buffer.from("planilla"));
  assert.equal(compararHuellas(h, h), "VERIFICADA");
});

test("huellas distintas: ALTERADA", () => {
  const a = calcularSha256(Buffer.from("planilla"));
  const b = calcularSha256(Buffer.from("planilla alterada"));
  assert.equal(compararHuellas(a, b), "ALTERADA");
});

test("ignora mayúsculas y espacios", () => {
  const h = calcularSha256(Buffer.from("x"));
  assert.equal(compararHuellas(h.toUpperCase(), ` ${h} `), "VERIFICADA");
});

test("falta una huella: null", () => {
  assert.equal(compararHuellas(null, "abc"), null);
  assert.equal(compararHuellas("abc", undefined), null);
});

test("longitud distinta: ALTERADA", () => {
  assert.equal(compararHuellas("abc", "abcd"), "ALTERADA");
});