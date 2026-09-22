export interface MapeoSIPE {
  tipoDocumento: string | null;
  numeroDocumento: string | null;
  numeroSeguroSocial: string | null;

  nombre: string | null;
  apellido: string | null;
  nombreCompleto: string | null;

  sueldo: string | null;
  horasExtras: string | null;
  impuestoSobreRenta: string | null;
  decimoTercerMes: string | null;
  vacaciones: string | null;
  comisiones: string | null;
  bonificaciones: string | null;
  combustible: string | null;
  dieta: string | null;
  salarioEnEspecie: string | null;
  viaticos: string | null;

  gastoRepresentacion: string | null;
  impuestoSobreRentaGastoRepresentacion: string | null;
  decimoTercerMesGastoRepresentacion: string | null;

  primasProduccion: string | null;
  dividendo: string | null;
  participacionBeneficioIngresos: string | null;
  gratificacionAguinaldo: string | null;
  preaviso: string | null;
  indemnizacion: string | null;
}

export interface EmpleadoSIPE {
  tipoDocumento: string;
  numeroDocumento: string;
  numeroSeguroSocial: string;

  nombre: string;
  apellido: string;

  sueldo: number;
  horasExtras: number;
  impuestoSobreRenta: number;
  decimoTercerMes: number;
  vacaciones: number;
  comisiones: number;
  bonificaciones: number;
  combustible: number;
  dieta: number;
  salarioEnEspecie: number;
  viaticos: number;

  gastoRepresentacion: number;
  impuestoSobreRentaGastoRepresentacion: number;
  decimoTercerMesGastoRepresentacion: number;

  primasProduccion: number;
  dividendo: number;
  participacionBeneficioIngresos: number;
  gratificacionAguinaldo: number;
  preaviso: number;
  indemnizacion: number;
}

function texto(valor: unknown): string {
  if (valor === null || valor === undefined) {
    return "";
  }

  return String(valor).trim();
}

function numero(valor: unknown): number {
  if (
    valor === null ||
    valor === undefined ||
    valor === ""
  ) {
    return 0;
  }

  const limpio = String(valor)
    .replace(/,/g, "")
    .replace(/\$/g, "")
    .trim();

  const resultado = Number(limpio);

  return Number.isFinite(resultado)
    ? resultado
    : 0;
}

function obtenerValor(
  fila: unknown[],
  encabezados: unknown[],
  columna: string | null
): unknown {

  if (!columna) {
    return "";
  }

  const indice = encabezados.findIndex(
    (encabezado) =>
      texto(encabezado).toLowerCase() ===
      columna.trim().toLowerCase()
  );

  if (indice === -1) {
    return "";
  }

  return fila[indice];
}

function separarNombreCompleto(
  nombreCompleto: string
): {
  nombre: string;
  apellido: string;
} {

  const partes = nombreCompleto
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (partes.length === 0) {
    return {
      nombre: "",
      apellido: ""
    };
  }

  if (partes.length === 1) {
    return {
      nombre: partes[0],
      apellido: ""
    };
  }

  /*
   * Regla inicial:
   *
   * Juan Carlos Pérez Rodríguez
   *
   * nombre:
   * Juan Carlos
   *
   * apellido:
   * Pérez Rodríguez
   */

  return {
    nombre: partes.slice(0, 2).join(" "),
    apellido: partes.slice(2).join(" ")
  };
}

export function normalizarFilas(
  filas: unknown[][],
  mapeo: MapeoSIPE
): EmpleadoSIPE[] {

  if (!filas || filas.length === 0) {
    return [];
  }

  const encabezados = filas[0];

  const datos = filas.slice(1);

  return datos
    .filter((fila) =>
      fila.some((valor) => texto(valor) !== "")
    )
    .map((fila) => {

      let nombre = texto(
        obtenerValor(
          fila,
          encabezados,
          mapeo.nombre
        )
      );

      let apellido = texto(
        obtenerValor(
          fila,
          encabezados,
          mapeo.apellido
        )
      );

      /*
       * Si la planilla solamente tiene
       * "NOMBRE COMPLETO", utilizamos esa columna.
       */

      if (!nombre && mapeo.nombreCompleto) {

        const nombreCompleto = texto(
          obtenerValor(
            fila,
            encabezados,
            mapeo.nombreCompleto
          )
        );

        const separado =
          separarNombreCompleto(nombreCompleto);

        nombre = separado.nombre;
        apellido = separado.apellido;
      }

      return {

        tipoDocumento:
          texto(
            obtenerValor(
              fila,
              encabezados,
              mapeo.tipoDocumento
            )
          ) || "Cédula",

        numeroDocumento:
          texto(
            obtenerValor(
              fila,
              encabezados,
              mapeo.numeroDocumento
            )
          ),

        numeroSeguroSocial:
          texto(
            obtenerValor(
              fila,
              encabezados,
              mapeo.numeroSeguroSocial
            )
          ),

        nombre,

        apellido,

        sueldo:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.sueldo
            )
          ),

        horasExtras:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.horasExtras
            )
          ),

        impuestoSobreRenta:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.impuestoSobreRenta
            )
          ),

        decimoTercerMes:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.decimoTercerMes
            )
          ),

        vacaciones:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.vacaciones
            )
          ),

        comisiones:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.comisiones
            )
          ),

        bonificaciones:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.bonificaciones
            )
          ),

        combustible:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.combustible
            )
          ),

        dieta:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.dieta
            )
          ),

        salarioEnEspecie:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.salarioEnEspecie
            )
          ),

        viaticos:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.viaticos
            )
          ),

        gastoRepresentacion:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.gastoRepresentacion
            )
          ),

        impuestoSobreRentaGastoRepresentacion:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.impuestoSobreRentaGastoRepresentacion
            )
          ),

        decimoTercerMesGastoRepresentacion:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.decimoTercerMesGastoRepresentacion
            )
          ),

        primasProduccion:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.primasProduccion
            )
          ),

        dividendo:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.dividendo
            )
          ),

        participacionBeneficioIngresos:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.participacionBeneficioIngresos
            )
          ),

        gratificacionAguinaldo:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.gratificacionAguinaldo
            )
          ),

        preaviso:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.preaviso
            )
          ),

        indemnizacion:
          numero(
            obtenerValor(
              fila,
              encabezados,
              mapeo.indemnizacion
            )
          )
      };
    });
}