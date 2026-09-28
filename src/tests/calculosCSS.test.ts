import test from "node:test";
import assert from "node:assert/strict";

import {
  calcularBaseCotizable,
  parsearMonto,
  verificarCalculos,
  verificarPlanilla,
  DECLARADOS_VACIOS
} from "../service/calculosCSS";
import type { EmpleadoSIPE } from "../service/normalizador";

function empleado(cambios: Partial<EmpleadoSIPE> = {}): EmpleadoSIPE {
  return {
    tipoDocumento: "Cédula",
    numeroDocumento: "8-123-4567",
    numeroSeguroSocial: "811234567",
    nombre: "JUAN",
    apellido: "PEREZ",
    sueldo: 1800,
    horasExtras: null,
    impuestoSobreRenta: null,
    decimoTercerMes: null,
    vacaciones: null,
    comisiones: null,
    bonificaciones: null,
    combustible: null,
    dieta: null,
    salarioEnEspecie: null,
    viaticos: null,
    gastoRepresentacion: null,
    impuestoSobreRentaGastoRepresentacion: null,
    decimoTercerMesGastoRepresentacion: null,
    primasProduccion: null,
    dividendo: null,
    participacionBeneficioIngresos: null,
    gratificacionAguinaldo: null,
    preaviso: null,
    indemnizacion: null,
    ...cambios
  };
}

// ------------------------------------------------------------
// Casos tomados de planilla_css.csv (datos ficticios del repo)
// ------------------------------------------------------------

test("montos correctos de planilla_css.csv quedan OK", () => {
  const casos: [number, number, number][] = [
    // sueldo, CSS 9.75 %, Seg. Educ. 1.25 %
    [1800, 175.5, 22.5],
    [1500, 146.25, 18.75],
    [900, 87.75, 11.25],
    [750, 73.13, 9.38],   // 73.125 → redondeo hacia arriba
    [850, 82.88, 10.63]   // 10.625 → redondeo hacia arriba
  ];

  for (const [sueldo, ss, se] of casos) {
    const v = verificarCalculos(
      empleado({ sueldo }),
      { seguroSocial: ss, seguroEducativo: se },
      2
    );
    assert.equal(v.estado, "OK", `sueldo ${sueldo}: ${v.mensajes.join(" ")}`);
  }
});

test("acepta 1 centavo de diferencia por redondeo distinto (73.12 vs 73.13)", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 750 }),
    { seguroSocial: 73.12, seguroEducativo: 9.37 },
    2
  );
  assert.equal(v.estado, "OK");
});

test("marca Anomalía si la cuota de Seguro Social no coincide", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 1800 }),
    { seguroSocial: 180, seguroEducativo: 22.5 },
    5
  );

  assert.equal(v.estado, "Anomalía");
  const ss = v.conceptos.find((c) => c.concepto === "seguroSocial")!;
  assert.equal(ss.estado, "Anomalía");
  assert.equal(ss.calculado, 175.5);
  assert.equal(ss.diferencia, 4.5);
  assert.equal(v.fila, 5);
  assert.match(v.mensajes[0], /Seguro Social: declarado 180\.00, esperado 175\.50/);
});

test("marca Anomalía si solo falla el Seguro Educativo", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 1800 }),
    { seguroSocial: 175.5, seguroEducativo: 18 },
    2
  );
  assert.equal(v.estado, "Anomalía");
  assert.equal(
    v.conceptos.find((c) => c.concepto === "seguroEducativo")!.estado,
    "Anomalía"
  );
});

test("una cuota declarada negativa es Anomalía", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 0 }),
    { seguroSocial: -0.01, seguroEducativo: null },
    2
  );
  assert.equal(v.estado, "Anomalía");
});

test("sin montos declarados queda No verificable (no es anomalía)", () => {
  const v = verificarCalculos(empleado(), DECLARADOS_VACIOS, 2);
  assert.equal(v.estado, "No verificable");
  assert.equal(v.mensajes.length, 0);
});

test("un sueldo con formato inválido deja la fila No verificable, no Anomalía", () => {
  const v = verificarCalculos(
    empleado({ sueldo: "1,800.00" }),
    { seguroSocial: 175.5, seguroEducativo: 22.5 },
    2
  );
  assert.equal(v.baseCotizable, null);
  assert.equal(v.estado, "No verificable");
});

test("un concepto cotizable inválido también impide calcular la base", () => {
  assert.equal(calcularBaseCotizable(empleado({ sueldo: 1000, comisiones: "abc" })), null);
});

test("sin sueldo no hay base y queda No verificable", () => {
  const v = verificarCalculos(
    empleado({ sueldo: null }),
    { seguroSocial: 100, seguroEducativo: 10 },
    2
  );
  assert.equal(v.baseCotizable, null);
  assert.equal(v.estado, "No verificable");
});

test("la base suma horas extras, vacaciones y comisiones, pero no el décimo", () => {
  const base = calcularBaseCotizable(
    empleado({
      sueldo: 1000,
      horasExtras: 100.1,
      vacaciones: 50.2,
      comisiones: 25,
      decimoTercerMes: 500,
      indemnizacion: 3000
    })
  );
  assert.equal(base, 1175.3);
});

test("parsearMonto sigue el formato acordado por el equipo", () => {
  assert.equal(parsearMonto("175.50"), 175.5);
  assert.equal(parsearMonto("175,50"), 175.5);
  assert.equal(parsearMonto("$ 175.50"), 175.5);
  assert.equal(parsearMonto(22.5), 22.5);
  // Separador de miles: ambiguo, se rechaza igual que en el normalizador.
  assert.equal(parsearMonto("1,800.00"), null);
  assert.equal(parsearMonto(""), null);
  assert.equal(parsearMonto("-"), null);
  assert.equal(parsearMonto("N/A"), null);
  assert.equal(parsearMonto(null), null);
});

test("verificarPlanilla cuenta anomalías, verificados y no verificables", () => {
  const resumen = verificarPlanilla(
    [empleado({ sueldo: 1800 }), empleado({ sueldo: 1500 }), empleado()],
    [
      { seguroSocial: 175.5, seguroEducativo: 22.5 },
      { seguroSocial: 999, seguroEducativo: 18.75 }
      // el tercero no tiene declarados
    ],
    [2, 3, 4]
  );

  assert.equal(resumen.totalVerificados, 1);
  assert.equal(resumen.totalAnomalias, 1);
  assert.equal(resumen.totalNoVerificables, 1);
  assert.deepEqual(resumen.verificaciones.map((v) => v.fila), [2, 3, 4]);
});
