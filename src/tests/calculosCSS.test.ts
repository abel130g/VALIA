import test from "node:test";
import assert from "node:assert/strict";

import {
  calcularBaseCotizable,
  parsearMonto,
  verificarCalculos,
  verificarPlanilla,
  tasaPatronal,
  TASAS_PATRONALES,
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

// ------------------------------------------------------------
// PB-19: cuota patronal con la tasa vigente en el período
// ------------------------------------------------------------

test("tasaPatronal: cortes de la Ley 462 (puntos básicos)", () => {
  assert.equal(tasaPatronal("2026-11"), 1325);
  assert.equal(tasaPatronal("2027-02"), 1325); // último mes al 13.25 %
  assert.equal(tasaPatronal("2027-03"), 1425); // primer mes al 14.25 %
  assert.equal(tasaPatronal("2029-02"), 1425); // último mes al 14.25 %
  assert.equal(tasaPatronal("2029-03"), 1525); // primer mes al 15.25 %
  assert.equal(tasaPatronal("2035-12"), 1525);
});

test("tasaPatronal: período vacío o mal formado no supone ninguna tasa", () => {
  for (const periodo of ["", "Sin período", "2027-3", "2027-13", "2027-00", "03/2027", null, undefined]) {
    assert.equal(tasaPatronal(periodo), null, `periodo ${String(periodo)}`);
  }
});

test("TASAS_PATRONALES cubre todos los meses sin huecos ni solapes", () => {
  for (let anio = 2025; anio <= 2031; anio++) {
    for (let mes = 1; mes <= 12; mes++) {
      const periodo = `${anio}-${String(mes).padStart(2, "0")}`;
      const tramos = TASAS_PATRONALES.filter(
        (t) => (t.desde === null || periodo >= t.desde) && (t.hasta === null || periodo <= t.hasta)
      );
      assert.equal(tramos.length, 1, periodo);
    }
  }
});

function patronal(v: ReturnType<typeof verificarCalculos>) {
  return v.conceptos.find((c) => c.concepto === "cuotaPatronal")!;
}

const OBRERAS_OK_1000 = { seguroSocial: 97.5, seguroEducativo: 12.5 };

test("cuota patronal correcta en cada tramo queda OK (misma base que el Seguro Social)", () => {
  const casos: [string, number][] = [
    ["2027-02", 132.5],
    ["2027-03", 142.5],
    ["2029-02", 142.5],
    ["2029-03", 152.5]
  ];
  for (const [periodo, cuota] of casos) {
    const v = verificarCalculos(
      empleado({ sueldo: 800, comisiones: 200 }), // base 1000
      { ...OBRERAS_OK_1000, cuotaPatronal: cuota },
      2,
      periodo
    );
    assert.equal(patronal(v).estado, "OK", `${periodo}: ${v.mensajes.join(" ")}`);
    assert.equal(patronal(v).calculado, cuota);
    assert.equal(v.estado, "OK");
  }
});

test("cuota patronal con la tasa del tramo anterior es Anomalía (2027-03 declarada al 13.25 %)", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 1000 }),
    { ...OBRERAS_OK_1000, cuotaPatronal: 132.5 },
    7,
    "2027-03"
  );
  const p = patronal(v);
  assert.equal(p.estado, "Anomalía");
  assert.equal(p.tasaPorcentaje, 14.25);
  assert.equal(p.calculado, 142.5);
  assert.equal(p.diferencia, -10);
  assert.equal(v.estado, "Anomalía");
  assert.match(v.mensajes[0], /Cuota patronal: declarado 132\.50, esperado 142\.50 .*2027-03/);
});

test("cuota patronal: misma tolerancia de 1 centavo (750 × 13.25 % = 99.375)", () => {
  for (const cuota of [99.38, 99.37]) {
    const v = verificarCalculos(
      empleado({ sueldo: 750 }),
      { seguroSocial: 73.13, seguroEducativo: 9.38, cuotaPatronal: cuota },
      2,
      "2026-11"
    );
    assert.equal(patronal(v).estado, "OK", String(cuota));
  }
  const fuera = verificarCalculos(
    empleado({ sueldo: 750 }),
    { seguroSocial: 73.13, seguroEducativo: 9.38, cuotaPatronal: 99.4 },
    2,
    "2026-11"
  );
  assert.equal(patronal(fuera).estado, "Anomalía");
});

test("sin período, la cuota patronal queda No verificable (nunca Anomalía)", () => {
  for (const periodo of [null, "", "Sin período"]) {
    const v = verificarCalculos(
      empleado({ sueldo: 1000 }),
      { ...OBRERAS_OK_1000, cuotaPatronal: 999 }, // claramente mal, pero sin tasa no se juzga
      2,
      periodo
    );
    const p = patronal(v);
    assert.equal(p.estado, "No verificable", String(periodo));
    assert.equal(p.tasaPorcentaje, null);
    assert.equal(p.calculado, null);
    assert.equal(v.estado, "OK"); // las obreras siguen verificándose
    assert.equal(v.mensajes.length, 0);
  }
});

test("si el documento no trae la cuota patronal por fila, queda No verificable", () => {
  const v = verificarCalculos(
    empleado({ sueldo: 1000 }),
    { ...OBRERAS_OK_1000, cuotaPatronal: null },
    2,
    "2027-03"
  );
  assert.equal(patronal(v).estado, "No verificable");
  assert.equal(patronal(v).calculado, 142.5);
  assert.equal(v.estado, "OK");
});

test("planillas guardadas antes de PB-19 (sin la clave cuotaPatronal) no dan un OK falso", () => {
  const v = verificarCalculos(empleado({ sueldo: 1000 }), OBRERAS_OK_1000, 2, "2027-03");
  assert.equal(patronal(v).estado, "No verificable");
  assert.equal(patronal(v).declarado, null);
  assert.equal(patronal(v).diferencia, null);
});

test("las cuotas obreras no dependen del período", () => {
  const sin = verificarCalculos(empleado({ sueldo: 1000 }), OBRERAS_OK_1000, 2);
  const con = verificarCalculos(empleado({ sueldo: 1000 }), OBRERAS_OK_1000, 2, "2029-03");
  const obreras = (v: typeof sin) => v.conceptos.filter((c) => c.concepto !== "cuotaPatronal");
  assert.deepEqual(obreras(sin), obreras(con));
});

test("verificarPlanilla pasa el período a cada trabajador", () => {
  const r = verificarPlanilla(
    [empleado({ sueldo: 1000 }), empleado({ sueldo: 1000 })],
    [
      { ...OBRERAS_OK_1000, cuotaPatronal: 142.5 },
      { ...OBRERAS_OK_1000, cuotaPatronal: 132.5 }
    ],
    [2, 3],
    "2027-03"
  );
  assert.equal(r.totalAnomalias, 1);
  assert.equal(r.totalVerificados, 1);
  assert.equal(r.verificaciones[1].fila, 3);
});
