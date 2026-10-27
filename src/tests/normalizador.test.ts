import test from "node:test";
import assert from "node:assert/strict";

import {
  validarEmpleado,
  contarResultados,
  type EmpleadoSIPE,
  type EmpleadoValidado
} from "../service/normalizador";

function crearEmpleadoValido(): EmpleadoSIPE {
  return {
    tipoDocumento: "Cédula",
    numeroDocumento: "8-123-4567",
    numeroSeguroSocial: "811234567",

    nombre: "JUAN",
    apellido: "PEREZ",

    sueldo: 1500,
    horasExtras: 0,
    impuestoSobreRenta: 0,
    decimoTercerMes: 0,
    vacaciones: 0,
    comisiones: 0,
    bonificaciones: 0,
    combustible: 0,
    dieta: 0,
    salarioEnEspecie: 0,
    viaticos: 0,

    gastoRepresentacion: 0,
    impuestoSobreRentaGastoRepresentacion: 0,
    decimoTercerMesGastoRepresentacion: 0,

    primasProduccion: 0,
    dividendo: 0,
    participacionBeneficioIngresos: 0,
    gratificacionAguinaldo: 0,
    preaviso: 0,
    indemnizacion: 0
  };
}

test("empleado válido no genera errores", () => {
  const empleado = crearEmpleadoValido();

  const errores = validarEmpleado(
    empleado,
    2
  );

  assert.equal(errores.length, 0);
});

test("detecta tipo de documento faltante", () => {
  const empleado = crearEmpleadoValido();

  empleado.tipoDocumento = "";

  const errores = validarEmpleado(
    empleado,
    2
  );

  assert.ok(
    errores.some(
      (error) =>
        error.campo === "tipoDocumento"
    )
  );
});

test("detecta formato incorrecto de cédula", () => {
  const empleado = crearEmpleadoValido();

  empleado.numeroDocumento = "CEDULA-MALA";

  const errores = validarEmpleado(
    empleado,
    2
  );

  assert.ok(
    errores.some(
      (error) =>
        error.campo === "numeroDocumento"
    )
  );
});

test("contarResultados cuenta válidos y errores", () => {
  const base = crearEmpleadoValido();

  const empleados: EmpleadoValidado[] = [
    {
      id: "1",
      fila: 2,
      empleado: base,
      valido: true,
      errores: []
    },
    {
      id: "2",
      fila: 3,
      empleado: base,
      valido: true,
      errores: []
    },
    {
      id: "3",
      fila: 4,
      empleado: base,
      valido: false,
      errores: [
        {
          fila: 4,
          campo: "tipoDocumento",
          mensaje: "Error de prueba"
        }
      ]
    }
  ];

  const resultado =
    contarResultados(empleados);

  assert.deepEqual(resultado, {
    total: 3,
    validos: 2,
    conErrores: 1
  });
});
