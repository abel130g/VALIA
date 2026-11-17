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

export const TIPOS_DOCUMENTO_VALIDOS = [
  "Cédula", "Cédula de Extranjero (E)", "Naturalizado (N)",
  "Panameño en el Extranjero (PE)", "Pasaporte"
] as const;

const CAMPOS_MONETARIOS: (keyof EmpleadoSIPE)[] = [
  "sueldo", "horasExtras", "impuestoSobreRenta", "decimoTercerMes",
  "vacaciones", "comisiones", "bonificaciones", "combustible",
  "dieta", "salarioEnEspecie", "viaticos", "gastoRepresentacion",
  "impuestoSobreRentaGastoRepresentacion", "decimoTercerMesGastoRepresentacion",
  "primasProduccion", "dividendo", "participacionBeneficioIngresos",
  "gratificacionAguinaldo", "preaviso", "indemnizacion"
];

const CAMPOS_OBLIGATORIOS: (keyof EmpleadoSIPE)[] = [
  "tipoDocumento", "numeroDocumento", "numeroSeguroSocial", "nombre", "apellido", "sueldo"
];

function texto(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  return String(valor).trim();
}

// LIMPIEZA NSS (Quita guiones y espacios)
export function limpiarNSS(valor: unknown): string {
  return texto(valor).replace(/[^\d]/g, "");
}

// LIMPIEZA DE NOMBRES (Quita números y caracteres raros)
export function limpiarNombre(valor: unknown): string {
  return texto(valor)
    .replace(/[0-9]/g, "")
    .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s'-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function numero(valor: unknown): number | string | null {
  if (valor === null || valor === undefined || texto(valor) === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : String(valor);
  const original = texto(valor);
  const limpio = original.replace(/^\$\s*/, "");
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

function obtenerValor(fila: unknown[], encabezados: unknown[], columna: string | null): unknown {
  if (!columna) return null;
  const indice = encabezados.findIndex(
    (encabezado) => texto(encabezado).toLowerCase() === texto(columna).toLowerCase()
  );
  if (indice === -1) return null;
  return fila[indice];
}

function separarNombreCompleto(nombreCompleto: string): { nombre: string; apellido: string } {
  const partes = nombreCompleto.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return { nombre: "", apellido: "" };
  if (partes.length === 1) return { nombre: partes[0], apellido: "" };
  if (partes.length === 2) return { nombre: partes[0], apellido: partes[1] };
  return {
    nombre: partes.slice(0, partes.length === 3 ? 1 : 2).join(" "),
    apellido: partes.slice(partes.length === 3 ? 1 : 2).join(" ")
  };
}

function generarIdEmpleado(fila: number, empleado: EmpleadoSIPE): string {
  const documento = empleado.numeroDocumento.trim();
  if (documento) return `empleado-${documento}-${fila}`;
  return `empleado-fila-${fila}`;
}

const PALABRAS_ENCABEZADO = [
  "tipo", "documento", "doc", "cedula", "cédula", "identificacion",
  "seguro", "social", "ssn", "nss", "nombre", "nombres", "apellido",
  "apellidos", "trabajador", "empleado", "name", "first", "last",
  "sueldo", "salario", "salary", "wage", "horas", "extras", "hours",
  "overtime", "ot", "impuesto", "renta", "isr", "tax", "income",
  "decimo", "décimo", "tercer", "aguinaldo", "christmas", "bonus",
  "vacaciones", "vacation", "comision", "comisiones", "commission",
  "bonificacion", "bonificaciones", "bonuses", "combustible", "fuel",
  "dieta", "diem", "viatico", "viaticos", "travel", "representacion",
  "representación", "prima", "primas", "production", "dividendo",
  "dividend", "preaviso", "indemnizacion", "severance", "notice"
];

function normalizarPalabra(valor: string): string {
  return valor.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function puntuarFilaEncabezado(fila: unknown[]): number {
  const celdas = fila.map((v) => texto(v)).filter((c) => c.length > 0);
  if (celdas.length < 2) return 0;
  let puntos = 0;
  for (const celda of celdas) {
    if (/\d/.test(celda)) continue;
    if (celda.length > 40) continue;
    const norm = normalizarPalabra(celda);
    if (PALABRAS_ENCABEZADO.some((p) => norm.includes(p))) puntos++;
  }
  return puntos;
}

export function detectarFilaEncabezado(filas: unknown[][]): number {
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
  return mejorPuntaje >= 3 ? mejorIndice : 0;
}

export function normalizarFilas(filas: unknown[][], mapeo: MapeoSIPE, indiceEncabezado = 0): EmpleadoNormalizado[] {
  if (!filas || filas.length < 2) return [];
  const encabezados = filas[0];
  const datos = filas.slice(1);
  const resultado: EmpleadoNormalizado[] = [];

  datos.forEach((fila, indice) => {
    const tieneContenido = fila.some((valor) => texto(valor) !== "");
    if (!tieneContenido) return;

    const numeroFila = indiceEncabezado + indice + 2;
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

    const empleado: EmpleadoSIPE = {
      tipoDocumento: canonizarTipoDocumento(obtenerValor(fila, encabezados, mapeo.tipoDocumento)),
      numeroDocumento: texto(obtenerValor(fila, encabezados, mapeo.numeroDocumento)),
      numeroSeguroSocial: limpiarNSS(obtenerValor(fila, encabezados, mapeo.numeroSeguroSocial)),
      nombre: limpiarNombre(nombre),
      apellido: limpiarNombre(apellido),

      sueldo: numero(obtenerValor(fila, encabezados, mapeo.sueldo)),
      horasExtras: numero(obtenerValor(fila, encabezados, mapeo.horasExtras)),
      impuestoSobreRenta: numero(obtenerValor(fila, encabezados, mapeo.impuestoSobreRenta)),
      decimoTercerMes: numero(obtenerValor(fila, encabezados, mapeo.decimoTercerMes)),
      vacaciones: numero(obtenerValor(fila, encabezados, mapeo.vacaciones)),
      comisiones: numero(obtenerValor(fila, encabezados, mapeo.comisiones)),
      bonificaciones: numero(obtenerValor(fila, encabezados, mapeo.bonificaciones)),
      combustible: numero(obtenerValor(fila, encabezados, mapeo.combustible)),
      dieta: numero(obtenerValor(fila, encabezados, mapeo.dieta)),
      salarioEnEspecie: numero(obtenerValor(fila, encabezados, mapeo.salarioEnEspecie)),
      viaticos: numero(obtenerValor(fila, encabezados, mapeo.viaticos)),
      gastoRepresentacion: numero(obtenerValor(fila, encabezados, mapeo.gastoRepresentacion)),
      impuestoSobreRentaGastoRepresentacion: numero(obtenerValor(fila, encabezados, mapeo.impuestoSobreRentaGastoRepresentacion)),
      decimoTercerMesGastoRepresentacion: numero(obtenerValor(fila, encabezados, mapeo.decimoTercerMesGastoRepresentacion)),
      primasProduccion: numero(obtenerValor(fila, encabezados, mapeo.primasProduccion)),
      dividendo: numero(obtenerValor(fila, encabezados, mapeo.dividendo)),
      participacionBeneficioIngresos: numero(obtenerValor(fila, encabezados, mapeo.participacionBeneficioIngresos)),
      gratificacionAguinaldo: numero(obtenerValor(fila, encabezados, mapeo.gratificacionAguinaldo)),
      preaviso: numero(obtenerValor(fila, encabezados, mapeo.preaviso)),
      indemnizacion: numero(obtenerValor(fila, encabezados, mapeo.indemnizacion))
    };

    resultado.push({ id: generarIdEmpleado(numeroFila, empleado), fila: numeroFila, empleado });
  });

  return resultado;
}

export function normalizarObjetosPDF(objetos: any[]): EmpleadoNormalizado[] {
  if (!Array.isArray(objetos)) return [];
  return objetos.map((obj, indice) => {
    const fila = indice + 1;
    let nombre = limpiarNombre(obj?.nombre);
    let apellido = limpiarNombre(obj?.apellido);
    
    if (nombre && nombre === apellido && nombre === texto(obj?.nombreCompleto)) {
      const separado = separarNombreCompleto(nombre);
      nombre = limpiarNombre(separado.nombre);
      apellido = limpiarNombre(separado.apellido);
    }
    if ((!nombre || !apellido) && texto(obj?.nombreCompleto)) {
      const separado = separarNombreCompleto(texto(obj.nombreCompleto));
      if (!nombre) nombre = limpiarNombre(separado.nombre);
      if (!apellido) apellido = limpiarNombre(separado.apellido);
    }

    const empleado: EmpleadoSIPE = {
      tipoDocumento: canonizarTipoDocumento(obj?.tipoDocumento),
      numeroDocumento: texto(obj?.numeroDocumento),
      numeroSeguroSocial: limpiarNSS(obj?.numeroSeguroSocial),
      nombre, apellido,
      sueldo: numero(obj?.sueldo),
      horasExtras: numero(obj?.horasExtras),
      impuestoSobreRenta: numero(obj?.impuestoSobreRenta),
      decimoTercerMes: numero(obj?.decimoTercerMes),
      vacaciones: numero(obj?.vacaciones),
      comisiones: numero(obj?.comisiones),
      bonificaciones: numero(obj?.bonificaciones),
      combustible: numero(obj?.combustible),
      dieta: numero(obj?.dieta),
      salarioEnEspecie: numero(obj?.salarioEnEspecie),
      viaticos: numero(obj?.viaticos),
      gastoRepresentacion: numero(obj?.gastoRepresentacion),
      impuestoSobreRentaGastoRepresentacion: numero(obj?.impuestoSobreRentaGastoRepresentacion),
      decimoTercerMesGastoRepresentacion: numero(obj?.decimoTercerMesGastoRepresentacion),
      primasProduccion: numero(obj?.primasProduccion),
      dividendo: numero(obj?.dividendo),
      participacionBeneficioIngresos: numero(obj?.participacionBeneficioIngresos),
      gratificacionAguinaldo: numero(obj?.gratificacionAguinaldo),
      preaviso: numero(obj?.preaviso),
      indemnizacion: numero(obj?.indemnizacion)
    };
    return { id: generarIdEmpleado(fila, empleado), fila, empleado };
  });
}

function normalizarTipoDocumento(valor: string): string {
  return valor.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function validarTipoDocumento(tipo: string): boolean {
  const tipoNormalizado = normalizarTipoDocumento(canonizarTipoDocumento(tipo));
  return TIPOS_DOCUMENTO_VALIDOS.some((permitido) => normalizarTipoDocumento(permitido) === tipoNormalizado);
}

function cantidadDigitos(valor: string): number {
  return (valor.match(/\d/g) || []).length;
}

function validarCedula(documento: string): boolean {
  const partes = documento.split("-");
  if (partes.length !== 3) return false;
  if (!partes.every((parte) => /^\d+$/.test(parte))) return false;
  const totalDigitos = cantidadDigitos(documento);
  if (totalDigitos < 1 || totalDigitos > 9) return false;
  return true;
}

function validarCedulaExtranjero(documento: string): boolean {
  return /^E-\d+-\d+$/.test(documento.toUpperCase());
}

function validarNaturalizado(documento: string): boolean {
  return /^N-\d+-\d+$/.test(documento.toUpperCase());
}

function validarPanamenoExtranjero(documento: string): boolean {
  return /^PE-\d+-\d+$/.test(documento.toUpperCase());
}

function validarFormatoDocumento(tipo: string, documento: string): boolean {
  const tipoNormalizado = normalizarTipoDocumento(canonizarTipoDocumento(tipo));
  switch (tipoNormalizado) {
    case "cedula": return validarCedula(documento);
    case "cedula de extranjero (e)": return validarCedulaExtranjero(documento);
    case "naturalizado (n)": return validarNaturalizado(documento);
    case "panameno en el extranjero (pe)": return validarPanamenoExtranjero(documento);
    case "pasaporte": return documento.trim().length > 0;
    default: return false;
  }
}

function validarTextoPersona(valor: string): boolean {
  return /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s'-]+$/.test(valor);
}

export function validarEmpleado(empleado: EmpleadoSIPE, numeroFila: number): ErrorValidacion[] {
  const errores: ErrorValidacion[] = [];

  if (!empleado.tipoDocumento) {
    errores.push({ fila: numeroFila, campo: "tipoDocumento", mensaje: "Falta el tipo de documento.", valor: empleado.tipoDocumento });
  } else if (!validarTipoDocumento(empleado.tipoDocumento)) {
    errores.push({ fila: numeroFila, campo: "tipoDocumento", mensaje: "El tipo de documento no es válido.", valor: empleado.tipoDocumento });
  }

  if (!empleado.numeroDocumento) {
    errores.push({ fila: numeroFila, campo: "numeroDocumento", mensaje: "Falta el número de documento.", valor: empleado.numeroDocumento });
  } else if (empleado.tipoDocumento && validarTipoDocumento(empleado.tipoDocumento) && !validarFormatoDocumento(empleado.tipoDocumento, empleado.numeroDocumento)) {
    errores.push({ fila: numeroFila, campo: "numeroDocumento", mensaje: "El número de documento no cumple con el formato.", valor: empleado.numeroDocumento });
  }

  if (!empleado.numeroSeguroSocial) {
    errores.push({ fila: numeroFila, campo: "numeroSeguroSocial", mensaje: "Falta el número de seguro social.", valor: empleado.numeroSeguroSocial });
  } else if (!/^\d{8,10}$/.test(empleado.numeroSeguroSocial)) {
    errores.push({ fila: numeroFila, campo: "numeroSeguroSocial", mensaje: "El NSS debe tener entre 8 y 10 dígitos numéricos.", valor: empleado.numeroSeguroSocial });

  }

  if (!empleado.nombre) {
    errores.push({ fila: numeroFila, campo: "nombre", mensaje: "Falta el nombre.", valor: empleado.nombre });
  } else if (!validarTextoPersona(empleado.nombre)) {
    errores.push({ fila: numeroFila, campo: "nombre", mensaje: "El nombre solo puede contener letras y espacios.", valor: empleado.nombre });
  }

  if (!empleado.apellido) {
    errores.push({ fila: numeroFila, campo: "apellido", mensaje: "Falta el apellido.", valor: empleado.apellido });
  } else if (!validarTextoPersona(empleado.apellido)) {
    errores.push({ fila: numeroFila, campo: "apellido", mensaje: "El apellido solo puede contener letras y espacios.", valor: empleado.apellido });
  }

  if (empleado.sueldo === null) {
    errores.push({ fila: numeroFila, campo: "sueldo", mensaje: "Falta el sueldo.", valor: empleado.sueldo });
  } else if (typeof empleado.sueldo !== "number" || !Number.isFinite(empleado.sueldo)) {
    errores.push({ fila: numeroFila, campo: "sueldo", mensaje: "El sueldo debe ser un número.", valor: empleado.sueldo });
  } else if (empleado.sueldo <= 0) {
    errores.push({ fila: numeroFila, campo: "sueldo", mensaje: "El sueldo debe ser mayor que 0.", valor: empleado.sueldo });
  }

  for (const campo of CAMPOS_MONETARIOS) {
    if (campo === "sueldo") continue;
    const valor = empleado[campo];
    if (valor === null) continue;
    if (typeof valor !== "number" || !Number.isFinite(valor)) {
      errores.push({ fila: numeroFila, campo, mensaje: `El campo "${campo}" debe contener un monto válido.`, valor });
      continue;
    }
    if (valor < 0) {
      errores.push({ fila: numeroFila, campo, mensaje: `El campo "${campo}" no puede ser negativo.`, valor });
    }
  }

  return errores;
}

export function validarEmpleados(normalizados: EmpleadoNormalizado[]): EmpleadoValidado[] {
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

export function contarResultados(empleados: EmpleadoValidado[]) {
  const total = empleados.length;
  const validos = empleados.filter((empleado) => empleado.valido).length;
  const conErrores = empleados.filter((empleado) => !empleado.valido).length;
  return { total, validos, conErrores };
}

export function detectarNombreEmpresa(filas: unknown[][], indiceEncabezado: number): string {
  const previas = filas.slice(0, indiceEncabezado);
  for (const fila of previas) {
    for (const celda of fila) {
      const valor = texto(celda);
      if (valor.length < 3) continue;
      if (/^\d+$/.test(valor)) continue;
      if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(valor)) continue;
      if (valor.endsWith(":")) continue;
      const limpio = valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
      if (limpio.length >= 3) return limpio;
    }
  }
  return "SIN_EMPRESA";
}

const MESES_ES: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06", julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10", noviembre: "11", diciembre: "12"
};

/**
 * Período del archivo si aparece antes del encabezado, o el mes
 * actual si no. Se conserva así para CSV/Excel (comportamiento
 * anterior a PB-19); para la tasa patronal se usa
 * `buscarPeriodo`, que no inventa.
 */
export function detectarPeriodo(filas: unknown[][], indiceEncabezado: number): string {
  const encontrado = buscarPeriodo(filas, indiceEncabezado);
  if (encontrado) return encontrado;
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
}

/** Período escrito en el archivo antes del encabezado, o null si no aparece. */
export function buscarPeriodo(filas: unknown[][], indiceEncabezado: number): string | null {
  const previas = filas.slice(0, indiceEncabezado);
  for (const fila of previas) {
    for (const celda of fila) {
      const valor = texto(celda).toLowerCase();
      if (!valor) continue;
      let m = valor.match(/\b(20\d{2})[-/](\d{1,2})\b/);
      if (m) return `${m[1]}-${String(m[2]).padStart(2, "0")}`;
      m = valor.match(/\b(\d{1,2})[-/](20\d{2})\b/);
      if (m) return `${m[2]}-${String(m[1]).padStart(2, "0")}`;
      for (const [nombre, num] of Object.entries(MESES_ES)) {
        const regex = new RegExp(`${nombre}[\\s\\-_/]*(20\\d{2})`, "i");
        const mm = valor.match(regex);
        if (mm) return `${mm[1]}-${num}`;
      }
    }
  }
  return null;
}

export function validarUnEmpleado(empleado: EmpleadoSIPE, fila: number): ErrorValidacion[] {
  return validarEmpleado(empleado, fila);
}