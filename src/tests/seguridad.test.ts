import test from "node:test";
import assert from "node:assert/strict";

import { esIdValido } from "../service/almacen";
import { detectarFormato } from "../service/detectorFormato";
import { ErrorProcesamiento } from "../service/errores";

// ============================================================
// PATH TRAVERSAL (HU-06 / HU-08)
// ============================================================
//
// El id de la URL se usa para construir la ruta del archivo en
// disco. Sin validación, GET/DELETE /api/planillas/..%2Fpackage
// leía o borraba archivos fuera de la carpeta uploads.

test("esIdValido acepta los ids que genera el sistema", () => {
  assert.ok(esIdValido("COMERCIAL_EJEMPLO_S_A_2026_09_0001"));
  assert.ok(esIdValido("SIN_EMPRESA_2026_09_0012"));
  assert.ok(esIdValido("abc-123_XYZ"));
});

test("esIdValido rechaza intentos de path traversal", () => {
  for (const id of [
    "../package",
    "..\\package",
    "../../etc/passwd",
    "%2e%2e%2fpackage",   // el navegador ya decodifica, pero por si acaso
    "planilla/../otra",
    "carpeta/archivo",
    "con espacio",
    "punto.json",
    "",
    "a".repeat(200)
  ]) {
    assert.equal(esIdValido(id), false, `debió rechazar: ${id}`);
  }
});

// ============================================================
// VALIDACIÓN DE CONTENIDO (HU-06)
// ============================================================

test("rechaza un ejecutable disfrazado de CSV", () => {
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.from([0x90, 0x00])]);
  assert.throws(
    () => detectarFormato(exe, "planilla.csv"),
    (e: unknown) => e instanceof ErrorProcesamiento && e.httpStatus === 415
  );
});

// ============================================================
// INYECCIÓN DE FÓRMULAS EN EL EXCEL (HU-06)
// ============================================================

import * as XLSX from "xlsx";
import { generarExcelSIPE } from "../service/generarexcel";
import type { EmpleadoSIPE } from "../service/normalizador";

function empleadoBase(cambios: Partial<EmpleadoSIPE>): EmpleadoSIPE {
  const cero = Object.fromEntries([
    "sueldo","horasExtras","impuestoSobreRenta","decimoTercerMes","vacaciones",
    "comisiones","bonificaciones","combustible","dieta","salarioEnEspecie","viaticos",
    "gastoRepresentacion","impuestoSobreRentaGastoRepresentacion",
    "decimoTercerMesGastoRepresentacion","primasProduccion","dividendo",
    "participacionBeneficioIngresos","gratificacionAguinaldo","preaviso","indemnizacion"
  ].map((k) => [k, 0]));
  return {
    tipoDocumento: "Cédula", numeroDocumento: "8-1-1", numeroSeguroSocial: "811111111",
    nombre: "JUAN", apellido: "PEREZ", ...cero, ...cambios
  } as EmpleadoSIPE;
}

test("el Excel neutraliza celdas de texto que empiezan con fórmula", () => {
  const buffer = generarExcelSIPE([
    empleadoBase({ nombre: "=cmd|' /C calc'!A1", apellido: "+1+2" })
  ]);
  const wb = XLSX.read(buffer, { type: "buffer" });
  const hoja = wb.Sheets["Planilla SIPE"];
  const filas = XLSX.utils.sheet_to_json(hoja, { header: 1 }) as string[][];
  const fila = filas[1];
  assert.ok(fila.includes("'=cmd|' /C calc'!A1") || fila.some((c) => String(c).startsWith("'=cmd")));
  assert.ok(fila.some((c) => String(c).startsWith("'+1+2")));
});
