// ============================================================
// normalizador.ts
// ============================================================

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

// ============================================================
// ESTRUCTURAS
// ============================================================

export interface ErrorValidacion {
  fila: number;
  campo: string;
  mensaje: string;
  valor?: unknown;
}

export interface EmpleadoSIPE {
  tipoDocumento: string;
  numeroDocumento: string;
  numeroSeguroSocial: string;

  nombre: string;
  apellido: string;

  sueldo: number | string | null;
  horasExtras: number | string | null;
  impuestoSobreRenta: number | string | null;
  decimoTercerMes: number | string | null;
  vacaciones: number | string | null;
  comisiones: number | string | null;
  bonificaciones: number | string | null;
  combustible: number | string | null;
  dieta: number | string | null;
  salarioEnEspecie: number | string | null;
  viaticos: number | string | null;

  gastoRepresentacion: number | string | null;
  impuestoSobreRentaGastoRepresentacion: number | string | null;
  decimoTercerMesGastoRepresentacion: number | string | null;

  primasProduccion: number | string | null;
  dividendo: number | string | null;
  participacionBeneficioIngresos: number | string | null;
  gratificacionAguinaldo: number | string | null;
  preaviso: number | string | null;
  indemnizacion: number | string | null;
}

export interface EmpleadoNormalizado {
  id: string;
  fila: number;
  empleado: EmpleadoSIPE;
}

export interface EmpleadoValidado extends EmpleadoNormalizado {
  valido: boolean;
  errores: ErrorValidacion[];
}

// ============================================================
// CONSTANTES
// ============================================================

/**
 * Estos son EXACTAMENTE los tipos de documento
 * definidos por la especificación proporcionada.
 */
export const TIPOS_DOCUMENTO_VALIDOS = [
  "Cédula",
  "Cédula de Extranjero (E)",
  "Naturalizado (N)",
  "Panameño en el Extranjero (PE)",
  "Pasaporte"
] as const;

/**
 * Campos monetarios.
 *
 * Todos son opcionales según la especificación,
 * excepto sueldo.
 */
const CAMPOS_MONETARIOS: (keyof EmpleadoSIPE)[] = [
  "sueldo",
  "horasExtras",
  "impuestoSobreRenta",
  "decimoTercerMes",
  "vacaciones",
  "comisiones",
  "bonificaciones",
  "combustible",
  "dieta",
  "salarioEnEspecie",
  "viaticos",
  "gastoRepresentacion",
  "impuestoSobreRentaGastoRepresentacion",
  "decimoTercerMesGastoRepresentacion",
  "primasProduccion",
  "dividendo",
  "participacionBeneficioIngresos",
  "gratificacionAguinaldo",
  "preaviso",
  "indemnizacion"
];

/**
 * Campos obligatorios según la especificación.
 */
const CAMPOS_OBLIGATORIOS: (keyof EmpleadoSIPE)[] = [
  "tipoDocumento",
  "numeroDocumento",
  "numeroSeguroSocial",
  "nombre",
  "apellido",
  "sueldo"
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

function texto(valor: unknown): string {
  if (valor === null || valor === undefined) {
    return "";
  }

  return String(valor).trim();
}

/**
 * Convierte un valor a número.
 *
 * IMPORTANTE:
 *
 * ""      -> null
 * null    -> null
 * "0"     -> 0
 * 0       -> 0
 * "500"   -> 500
 * "500.50" -> 500.50
 *
 * NO convierte automáticamente null a 0.
 */
// Conserva el texto inválido para mostrarlo, persistirlo y bloquear la exportación.
export function numero(valor: unknown): number | string | null {
  if (valor === null || valor === undefined || texto(valor) === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : String(valor);
  const original = texto(valor);
  const limpio = original.replace(/^\$\s*/, "");
  // Formato acordado: sin miles; punto o coma decimal con 1–2 decimales.
  // 1,000 es ambiguo: se conserva y se rechaza; nunca se eliminan comas.
  if (!/^-?\d+(?:[.,]\d{1,2})?$/.test(limpio)) return original;
  const resultado = Number(limpio.replace(",", "."));
  return Number.isFinite(resultado) ? resultado : original;
}

export function canonizarTipoDocumento(valor: unknown): string {
  const original = texto(valor);
  const clave = normalizarTipoDocumento(original).replace(/\s+/g, " ");
  for (const tipo of TIPOS_DOCUMENTO_VALIDOS) {
    const canonico = normalizarTipoDocumento(tipo);
    if (clave === canonico || clave === canonico.replace(/ \([a-z]+\)$/, "")) return tipo;
  }
  return original;
}

/**
 * Busca una columna por nombre.
 */
function obtenerValor(
  fila: unknown[],
  encabezados: unknown[],
  columna: string | null
): unknown {
  if (!columna) {
    return null;
  }

  const indice = encabezados.findIndex(
    (encabezado) =>
      texto(encabezado).toLowerCase() ===
      texto(columna).toLowerCase()
  );

  if (indice === -1) {
    return null;
  }

  return fila[indice];
}

/**
 * Separa un nombre completo.
 *
 * Ejemplo:
 *
 * "Juan Carlos Pérez Rodríguez"
 *
 * nombre:
 * "Juan Carlos"
 *
 * apellido:
 * "Pérez Rodríguez"
 *
 * Esto es una regla de respaldo.
 *
 * Si Gemini ya entrega nombre y apellido separados,
 * esos valores tienen prioridad.
 */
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

  if (partes.length === 2) {
    return {
      nombre: partes[0],
      apellido: partes[1]
    };
  }

  /**
   * Regla de respaldo:
   * primeras dos palabras = nombre
   * resto = apellido
   */
  return {
    nombre: partes.slice(0, partes.length === 3 ? 1 : 2).join(" "),
    apellido: partes.slice(partes.length === 3 ? 1 : 2).join(" ")
  };
}

/**
 * Genera un ID temporal para identificar al empleado.
 */
function generarIdEmpleado(
  fila: number,
  empleado: EmpleadoSIPE
): string {
  const documento =
    empleado.numeroDocumento.trim();

  if (documento) {
    return `empleado-${documento}-${fila}`;
  }

  return `empleado-fila-${fila}`;
}

// ============================================================
// DETECTAR ENCABEZADO
// ============================================================

/**
 * Palabras que suelen aparecer en los ENCABEZADOS de una
 * planilla, en español e inglés. Se usan para puntuar cada
 * fila y elegir la que más parece un encabezado.
 */
const PALABRAS_ENCABEZADO = [
  // identificación
  "tipo", "documento", "doc", "cedula", "cédula", "identificacion",
  "seguro", "social", "ssn", "nss",
  // nombre
  "nombre", "nombres", "apellido", "apellidos", "trabajador", "empleado",
  "name", "first", "last",
  // montos
  "sueldo", "salario", "salary", "wage",
  "horas", "extras", "hours", "overtime", "ot",
  "impuesto", "renta", "isr", "tax", "income",
  "decimo", "décimo", "tercer", "aguinaldo", "christmas", "bonus",
  "vacaciones", "vacation", "comision", "comisiones", "commission",
  "bonificacion", "bonificaciones", "bonuses",
  "combustible", "fuel", "dieta", "diem", "viatico", "viaticos", "travel",
  "representacion", "representación", "prima", "primas", "production",
  "dividendo", "dividend", "preaviso", "indemnizacion", "severance", "notice"
];

function normalizarPalabra(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Puntúa una fila como candidata a encabezado: cuenta cuántas
 * de sus celdas coinciden con palabras típicas de encabezado.
 *
 * Solo cuenta celdas cortas y sin dígitos (un encabezado dice
 * "Sueldo", no "1500.00"), así una fila de DATOS no gana. Una
 * fila de TÍTULO tiene una sola celda llena, así que aunque
 * mencione "nombre" no supera a la fila de encabezados real.
 */
function puntuarFilaEncabezado(fila: unknown[]): number {
  const celdas = fila.map((v) => texto(v)).filter((c) => c.length > 0);

  // Una fila de encabezado tiene varias columnas con nombre.
  if (celdas.length < 2) return 0;

  let puntos = 0;
  for (const celda of celdas) {
    if (/\d/.test(celda)) continue;          // valores numéricos → no es encabezado
    if (celda.length > 40) continue;         // frases largas → es un título
    const norm = normalizarPalabra(celda);
    if (PALABRAS_ENCABEZADO.some((p) => norm.includes(p))) puntos++;
  }
  return puntos;
}

/**
 * Devuelve el índice de la fila de encabezados.
 *
 * Antes tomaba la PRIMERA fila que contuviera "cédula",
 * "documento" o "nombre". Eso fallaba con:
 *  - encabezados en inglés (saltaba a la primera fila de datos,
 *    que contiene el valor "Cédula");
 *  - un título como "Planilla ... (nombre completo, ...)" que
 *    se tomaba como encabezado por mencionar "nombre".
 *
 * Ahora elige la fila con mayor puntaje de encabezado dentro de
 * las primeras filas del archivo. Si ninguna puntúa, usa la 0.
 */
export function detectarFilaEncabezado(
  filas: unknown[][]
): number {
  const limite = Math.min(filas.length, 15);

  let mejorIndice = -1;
  let mejorPuntaje = 0;

  for (let i = 0; i < limite; i++) {
    const puntaje = puntuarFilaEncabezado(filas[i]);
    if (puntaje > mejorPuntaje) {
      mejorPuntaje = puntaje;
      mejorIndice = i;
    }
  }

  // Se exige un mínimo para no confundir una fila de datos suelta
  // con un encabezado. Con menos de 3 coincidencias, se asume que
  // el encabezado está en la primera fila.
  return mejorPuntaje >= 3 ? mejorIndice : 0;
}

// ============================================================
// NORMALIZAR EXCEL / CSV
// ============================================================

export function normalizarFilas(
  filas: unknown[][],
  mapeo: MapeoSIPE,
  indiceEncabezado = 0
): EmpleadoNormalizado[] {
  if (!filas || filas.length < 2) {
    return [];
  }

  const encabezados = filas[0];

  const datos = filas.slice(1);

  const resultado: EmpleadoNormalizado[] = [];

  datos.forEach((fila, indice) => {
    /**
     * Ignoramos filas completamente vacías.
     */
    const tieneContenido = fila.some(
      (valor) => texto(valor) !== ""
    );

    if (!tieneContenido) {
      return;
    }

    const numeroFila = indiceEncabezado + indice + 2;

    // --------------------------------------------------------
    // NOMBRE
    // --------------------------------------------------------

    const mismaColumna = !!mapeo.nombre && !!mapeo.apellido &&
      texto(mapeo.nombre).toLowerCase() === texto(mapeo.apellido).toLowerCase();
    const columnaCompleta = mapeo.nombreCompleto || (mismaColumna ? mapeo.nombre : null);
    const completo = texto(obtenerValor(fila, encabezados, columnaCompleta));
    let { nombre, apellido } = separarNombreCompleto(completo);
    if (!mismaColumna) {
      const independiente = (columna: string | null) => columna &&
        texto(columna).toLowerCase() !== texto(columnaCompleta).toLowerCase();
      if (independiente(mapeo.nombre)) nombre = texto(obtenerValor(fila, encabezados, mapeo.nombre)) || nombre;
      if (independiente(mapeo.apellido)) apellido = texto(obtenerValor(fila, encabezados, mapeo.apellido)) || apellido;
    }

    // --------------------------------------------------------
    // EMPLEADO
    // --------------------------------------------------------

    const empleado: EmpleadoSIPE = {
      tipoDocumento: canonizarTipoDocumento(
        obtenerValor(
          fila,
          encabezados,
          mapeo.tipoDocumento
        )
      ),

      numeroDocumento: texto(
        obtenerValor(
          fila,
          encabezados,
          mapeo.numeroDocumento
        )
      ),

      numeroSeguroSocial: texto(
        obtenerValor(
          fila,
          encabezados,
          mapeo.numeroSeguroSocial
        )
      ),

      nombre,

      apellido,

      sueldo: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.sueldo
        )
      ),

      horasExtras: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.horasExtras
        )
      ),

      impuestoSobreRenta: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.impuestoSobreRenta
        )
      ),

      decimoTercerMes: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.decimoTercerMes
        )
      ),

      vacaciones: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.vacaciones
        )
      ),

      comisiones: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.comisiones
        )
      ),

      bonificaciones: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.bonificaciones
        )
      ),

      combustible: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.combustible
        )
      ),

      dieta: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.dieta
        )
      ),

      salarioEnEspecie: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.salarioEnEspecie
        )
      ),

      viaticos: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.viaticos
        )
      ),

      gastoRepresentacion: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.gastoRepresentacion
        )
      ),

      impuestoSobreRentaGastoRepresentacion: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.impuestoSobreRentaGastoRepresentacion
        )
      ),

      decimoTercerMesGastoRepresentacion: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.decimoTercerMesGastoRepresentacion
        )
      ),

      primasProduccion: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.primasProduccion
        )
      ),

      dividendo: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.dividendo
        )
      ),

      participacionBeneficioIngresos: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.participacionBeneficioIngresos
        )
      ),

      gratificacionAguinaldo: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.gratificacionAguinaldo
        )
      ),

      preaviso: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.preaviso
        )
      ),

      indemnizacion: numero(
        obtenerValor(
          fila,
          encabezados,
          mapeo.indemnizacion
        )
      )
    };

    resultado.push({
      id: generarIdEmpleado(
        numeroFila,
        empleado
      ),
      fila: numeroFila,
      empleado
    });
  });

  return resultado;
}

// ============================================================
// NORMALIZAR PDF / GEMINI
// ============================================================

export function normalizarObjetosPDF(
  objetos: any[]
): EmpleadoNormalizado[] {
  if (!Array.isArray(objetos)) {
    return [];
  }

  return objetos.map((obj, indice) => {
    const fila = indice + 1;

    let nombre = texto(obj?.nombre);
    let apellido = texto(obj?.apellido);
    if (nombre && nombre === apellido && nombre === texto(obj?.nombreCompleto)) {
      const separado = separarNombreCompleto(nombre);
      nombre = separado.nombre;
      apellido = separado.apellido;
    }

    /**
     * Si Gemini solamente devolvió nombreCompleto,
     * lo separamos.
     */
    if (
      (!nombre || !apellido) &&
      texto(obj?.nombreCompleto)
    ) {
      const separado =
        separarNombreCompleto(
          texto(obj.nombreCompleto)
        );

      if (!nombre) {
        nombre = separado.nombre;
      }

      if (!apellido) {
        apellido = separado.apellido;
      }
    }

    const empleado: EmpleadoSIPE = {
      tipoDocumento:
        canonizarTipoDocumento(obj?.tipoDocumento),

      numeroDocumento:
        texto(obj?.numeroDocumento),

      numeroSeguroSocial:
        texto(obj?.numeroSeguroSocial),

      nombre,

      apellido,

      sueldo:
        numero(obj?.sueldo),

      horasExtras:
        numero(obj?.horasExtras),

      impuestoSobreRenta:
        numero(obj?.impuestoSobreRenta),

      decimoTercerMes:
        numero(obj?.decimoTercerMes),

      vacaciones:
        numero(obj?.vacaciones),

      comisiones:
        numero(obj?.comisiones),

      bonificaciones:
        numero(obj?.bonificaciones),

      combustible:
        numero(obj?.combustible),

      dieta:
        numero(obj?.dieta),

      salarioEnEspecie:
        numero(obj?.salarioEnEspecie),

      viaticos:
        numero(obj?.viaticos),

      gastoRepresentacion:
        numero(obj?.gastoRepresentacion),

      impuestoSobreRentaGastoRepresentacion:
        numero(
          obj?.impuestoSobreRentaGastoRepresentacion
        ),

      decimoTercerMesGastoRepresentacion:
        numero(
          obj?.decimoTercerMesGastoRepresentacion
        ),

      primasProduccion:
        numero(obj?.primasProduccion),

      dividendo:
        numero(obj?.dividendo),

      participacionBeneficioIngresos:
        numero(
          obj?.participacionBeneficioIngresos
        ),

      gratificacionAguinaldo:
        numero(obj?.gratificacionAguinaldo),

      preaviso:
        numero(obj?.preaviso),

      indemnizacion:
        numero(obj?.indemnizacion)
    };

    return {
      id: generarIdEmpleado(
        fila,
        empleado
      ),
      fila,
      empleado
    };
  });
}

// ============================================================
// VALIDACIONES
// ============================================================

/**
 * Normaliza el nombre del tipo de documento
 * para comparar sin problemas de mayúsculas/minúsculas.
 */
function normalizarTipoDocumento(
  valor: string
): string {
  return valor
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Valida que el tipo de documento sea exactamente
 * uno de los permitidos.
 */
function validarTipoDocumento(
  tipo: string
): boolean {
  const tipoNormalizado =
    normalizarTipoDocumento(canonizarTipoDocumento(tipo));

  return TIPOS_DOCUMENTO_VALIDOS.some(
    (permitido) =>
      normalizarTipoDocumento(permitido) ===
      tipoNormalizado
  );
}

/**
 * Cuenta solamente los dígitos.
 */
function cantidadDigitos(
  valor: string
): number {
  return (valor.match(/\d/g) || []).length;
}

/**
 * CÉDULA NACIONAL
 *
 * Ejemplo:
 * 8-123-4567
 *
 * Reglas:
 * - debe tener dos guiones
 * - solamente números en las partes
 * - máximo 9 dígitos en total
 * - al menos 1 dígito en cada parte
 *
 * Ejemplos aceptados:
 *
 * 8-123-4567
 * 8-12-3456
 * 1-1-1
 */
function validarCedula(
  documento: string
): boolean {
  const partes = documento.split("-");

  if (partes.length !== 3) {
    return false;
  }

  if (
    !partes.every(
      (parte) => /^\d+$/.test(parte)
    )
  ) {
    return false;
  }

  const totalDigitos =
    cantidadDigitos(documento);

  if (
    totalDigitos < 1 ||
    totalDigitos > 9
  ) {
    return false;
  }

  return true;
}

/**
 * CÉDULA DE EXTRANJERO
 *
 * Ejemplo:
 * E-8-12345
 *
 * Se exige:
 * E + guion + números + guion + números.
 */
function validarCedulaExtranjero(
  documento: string
): boolean {
  return /^E-\d+-\d+$/.test(
    documento.toUpperCase()
  );
}

/**
 * NATURALIZADO
 *
 * Ejemplo:
 * N-8-456789
 */
function validarNaturalizado(
  documento: string
): boolean {
  return /^N-\d+-\d+$/.test(
    documento.toUpperCase()
  );
}

/**
 * PANAMEÑO EN EL EXTRANJERO
 *
 * Ejemplo:
 * PE-5-614
 */
function validarPanamenoExtranjero(
  documento: string
): boolean {
  return /^PE-\d+-\d+$/.test(
    documento.toUpperCase()
  );
}

/**
 * Valida el documento dependiendo del tipo.
 */
function validarFormatoDocumento(
  tipo: string,
  documento: string
): boolean {
  const tipoNormalizado =
    normalizarTipoDocumento(canonizarTipoDocumento(tipo));

  switch (tipoNormalizado) {
    case "cedula":
      return validarCedula(documento);

    case "cedula de extranjero (e)":
      return validarCedulaExtranjero(
        documento
      );

    case "naturalizado (n)":
      return validarNaturalizado(
        documento
      );

    case "panameno en el extranjero (pe)":
      return validarPanamenoExtranjero(
        documento
      );

    case "pasaporte":
      /**
       * La especificación proporcionada no
       * establece un patrón concreto para
       * pasaporte.
       *
       * Por eso no inventamos uno.
       *
       * Se valida que no esté vacío.
       */
      return documento.trim().length > 0;

    default:
      return false;
  }
}

/**
 * Solo letras y espacios.
 *
 * Permite:
 * - letras normales
 * - tildes
 * - Ñ
 * - Ü
 */
function validarTextoPersona(
  valor: string
): boolean {
  return /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s]+$/.test(
    valor
  );
}

/**
 * Valida un trabajador.
 *
 * AHORA ES EXPORTADA
 * para que el server.ts pueda usarla
 * al revalidar un empleado editado.
 */
export function validarEmpleado(
  empleado: EmpleadoSIPE,
  numeroFila: number
): ErrorValidacion[] {
  const errores: ErrorValidacion[] = [];

  // ==========================================================
  // CAMPOS OBLIGATORIOS
  // ==========================================================

  if (!empleado.tipoDocumento) {
    errores.push({
      fila: numeroFila,
      campo: "tipoDocumento",
      mensaje: "Falta el tipo de documento.",
      valor: empleado.tipoDocumento
    });
  } else if (
    !validarTipoDocumento(
      empleado.tipoDocumento
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "tipoDocumento",
      mensaje:
        "El tipo de documento no es válido. Debe ser Cédula, Cédula de Extranjero (E), Naturalizado (N), Panameño en el Extranjero (PE) o Pasaporte.",
      valor: empleado.tipoDocumento
    });
  }

  // ==========================================================

  if (!empleado.numeroDocumento) {
    errores.push({
      fila: numeroFila,
      campo: "numeroDocumento",
      mensaje: "Falta el número de documento.",
      valor: empleado.numeroDocumento
    });
  } else if (
    empleado.tipoDocumento &&
    validarTipoDocumento(
      empleado.tipoDocumento
    ) &&
    !validarFormatoDocumento(
      empleado.tipoDocumento,
      empleado.numeroDocumento
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "numeroDocumento",
      mensaje:
        "El número de documento no cumple con el formato permitido para el tipo de documento seleccionado.",
      valor: empleado.numeroDocumento
    });
  }

  // ==========================================================

  if (!empleado.numeroSeguroSocial) {
    errores.push({
      fila: numeroFila,
      campo: "numeroSeguroSocial",
      mensaje: "Falta el número de seguro social.",
      valor: empleado.numeroSeguroSocial
    });
  } else if (
    !/^\d{8,10}$/.test(
      empleado.numeroSeguroSocial
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "numeroSeguroSocial",
      mensaje:
        "El número de seguro social debe contener entre 8 y 10 dígitos numéricos, sin guiones.",
      valor: empleado.numeroSeguroSocial
    });
  }

  // ==========================================================

  if (!empleado.nombre) {
    errores.push({
      fila: numeroFila,
      campo: "nombre",
      mensaje: "Falta el nombre.",
      valor: empleado.nombre
    });
  } else if (
    !validarTextoPersona(
      empleado.nombre
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "nombre",
      mensaje:
        "El nombre solo puede contener letras y espacios.",
      valor: empleado.nombre
    });
  }

  // ==========================================================

  if (!empleado.apellido) {
    errores.push({
      fila: numeroFila,
      campo: "apellido",
      mensaje: "Falta el apellido.",
      valor: empleado.apellido
    });
  } else if (
    !validarTextoPersona(
      empleado.apellido
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "apellido",
      mensaje:
        "El apellido solo puede contener letras y espacios.",
      valor: empleado.apellido
    });
  }

  // ==========================================================
  // SUELDO
  // ==========================================================

  if (empleado.sueldo === null) {
    errores.push({
      fila: numeroFila,
      campo: "sueldo",
      mensaje: "Falta el sueldo.",
      valor: empleado.sueldo
    });
  } else if (
    typeof empleado.sueldo !== "number" ||
    !Number.isFinite(
      empleado.sueldo
    )
  ) {
    errores.push({
      fila: numeroFila,
      campo: "sueldo",
      mensaje: "El sueldo debe ser un número.",
      valor: empleado.sueldo
    });
  } else if (
    empleado.sueldo <= 0
  ) {
    errores.push({
      fila: numeroFila,
      campo: "sueldo",
      mensaje: "El sueldo debe ser mayor que 0.",
      valor: empleado.sueldo
    });
  }

  // ==========================================================
  // RESTO DE CAMPOS MONETARIOS
  // ==========================================================

  for (
    const campo of CAMPOS_MONETARIOS
  ) {
    /**
     * Ya validamos sueldo arriba.
     */
    if (campo === "sueldo") {
      continue;
    }

    const valor =
      empleado[campo];

    /**
     * IMPORTANTE:
     *
     * null está permitido porque el campo
     * es opcional.
     */
    if (valor === null) {
      continue;
    }

    /**
     * El valor debe ser numérico.
     */
    if (
      typeof valor !== "number" ||
      !Number.isFinite(valor)
    ) {
      errores.push({
        fila: numeroFila,
        campo,
        mensaje:
          `El campo "${campo}" debe contener un monto válido, sin separadores de miles (ejemplo: 500.50 o 500,50).`,
        valor
      });

      continue;
    }

    /**
     * Los montos no pueden ser negativos.
     */
    if (valor < 0) {
      errores.push({
        fila: numeroFila,
        campo,
        mensaje:
          `El campo "${campo}" no puede ser negativo.`,
        valor
      });
    }
  }

  return errores;
}

// ============================================================
// VALIDAR TODOS LOS EMPLEADOS
// ============================================================

export function validarEmpleados(
  normalizados: EmpleadoNormalizado[]
): EmpleadoValidado[] {
  const grupos = new Map<string, number[]>();
  for (const registro of normalizados) {
    const documento = registro.empleado.numeroDocumento.trim().toUpperCase();
    if (documento) grupos.set(documento, [...(grupos.get(documento) || []), registro.fila]);
  }
  return normalizados.map(registro => {
    const errores = validarEmpleado(registro.empleado, registro.fila);
    const documento = registro.empleado.numeroDocumento.trim().toUpperCase();
    const filas = grupos.get(documento) || [];
    if (filas.length > 1) errores.push({
      fila: registro.fila, campo: "numeroDocumento", valor: registro.empleado.numeroDocumento,
      mensaje: `Documento duplicado. Aparece en las filas ${filas.join(", ")}.`
    });
    return { ...registro, valido: errores.length === 0, errores };
  });
}

// ============================================================
// UTILIDADES PARA EL FRONTEND
// ============================================================

export function contarResultados(
  empleados: EmpleadoValidado[]
) {
  const total =
    empleados.length;

  const validos =
    empleados.filter(
      (empleado) =>
        empleado.valido
    ).length;

  const conErrores =
    empleados.filter(
      (empleado) =>
        !empleado.valido
    ).length;

  return {
    total,
    validos,
    conErrores
  };
}

// ============================================================
// DETECCIÓN DE NOMBRE DE EMPRESA
// ============================================================

/**
 * Toma las filas previas al encabezado y busca un nombre
 * de empresa plausible.
 */
export function detectarNombreEmpresa(
  filas: unknown[][],
  indiceEncabezado: number
): string {
  const previas = filas.slice(0, indiceEncabezado);

  for (const fila of previas) {
    for (const celda of fila) {
      const valor = texto(celda);

      // Ignoramos celdas cortas, numéricas o que parezcan fechas
      if (valor.length < 3) continue;
      if (/^\d+$/.test(valor)) continue;
      if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(valor)) continue;

      // Ignoramos etiquetas ("RAZON SOCIAL / EMPLEADOR:"): el valor
      // real está en la celda siguiente de la misma fila.
      if (valor.endsWith(":")) continue;

      // Normalizamos: mayúsculas, sin tildes, espacios→_
      const limpio = valor
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40);

      if (limpio.length >= 3) {
        return limpio;
      }
    }
  }

  return "SIN_EMPRESA";
}

// ============================================================
// DETECCIÓN DE PERÍODO (AÑO-MES)
// ============================================================

const MESES_ES: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04",
  mayo: "05", junio: "06", julio: "07", agosto: "08",
  septiembre: "09", setiembre: "09", octubre: "10",
  noviembre: "11", diciembre: "12"
};

/**
 * Busca un período en las filas previas al encabezado.
 * Devuelve "YYYY-MM".
 */
export function detectarPeriodo(
  filas: unknown[][],
  indiceEncabezado: number
): string {
  const previas = filas.slice(0, indiceEncabezado);

  for (const fila of previas) {
    for (const celda of fila) {
      const valor = texto(celda).toLowerCase();
      if (!valor) continue;

      // 2026-03
      let m = valor.match(/\b(20\d{2})[-/](\d{1,2})\b/);
      if (m) {
        return `${m[1]}-${String(m[2]).padStart(2, "0")}`;
      }

      // 03/2026
      m = valor.match(/\b(\d{1,2})[-/](20\d{2})\b/);
      if (m) {
        return `${m[2]}-${String(m[1]).padStart(2, "0")}`;
      }

      // marzo 2026 / MARZO-2026
      for (const [nombre, num] of Object.entries(MESES_ES)) {
        const regex = new RegExp(
          `${nombre}[\\s\\-_/]*(20\\d{2})`,
          "i"
        );
        const mm = valor.match(regex);
        if (mm) {
          return `${mm[1]}-${num}`;
        }
      }
    }
  }

  // Fallback: mes/año actual
  const hoy = new Date();
  const yyyy = hoy.getFullYear();
  const mm = String(hoy.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

// ============================================================
// VALIDAR UN SOLO EMPLEADO (para revalidación al editar)
// ============================================================

export function validarUnEmpleado(
  empleado: EmpleadoSIPE,
  fila: number
): ErrorValidacion[] {
  return validarEmpleado(empleado, fila);
}