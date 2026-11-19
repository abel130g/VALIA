// PB-13, fase 4: enmascarado de identificadores personales antes de hablar con Gemini.
//
// Gemini solo recibe los ENCABEZADOS de una planilla CSV/Excel, nunca los datos. Aun así
// una fila mal detectada como encabezado podría traer cédulas o números de seguro social:
// aquí se sustituyen por marcadores y, al volver la respuesta, se restauran los textos
// originales (el normalizador sigue trabajando con los encabezados reales).

/** Cédula panameña y variantes: 8-123-456, PE-12-345, E-8-12345, 8-NT-1-1234, 3-AV-12-345. */
const CEDULA = /\b(?:PE|E|N|\d{1,2})(?:-[A-Z]{1,2})?-\d{1,4}-\d{1,6}\b/gi;
/** Cualquier secuencia de 6 o más dígitos (seguro social, pasaporte numérico, teléfonos, cuentas). */
const NUMERO_LARGO = /\d{6,}/g;
const LARGO_MAXIMO = 100;

/** Enmascara un texto. Un encabezado normal ("SALARIO", "CUOTA S.S. 9.75%") no cambia. */
export function enmascararIdentificadores(texto: string): string {
  return texto
    .replace(CEDULA, "[ID]")
    .replace(NUMERO_LARGO, "[NUM]")
    .slice(0, LARGO_MAXIMO);
}

/** Marcadores de una cadena de entrada ya enmascarada: no son datos personales. */
export interface ListaEnmascarada {
  /** Lo que se envía al modelo; cada elemento es único. */
  enviados: string[];
  /** Devuelve el texto original de un elemento enviado (o el mismo texto si no se reconoce). */
  restaurar: (enviado: string) => string;
  /** Cuántos elementos tuvieron que modificarse. */
  modificados: number;
}

export function enmascararLista(originales: string[]): ListaEnmascarada {
  const usados = new Set<string>();
  const aOriginal = new Map<string, string>();
  let modificados = 0;
  const enviados = originales.map((original, i) => {
    let masc = enmascararIdentificadores(original);
    if (masc !== original) modificados++;
    // Dos encabezados distintos pueden quedar iguales tras enmascarar: se numeran.
    if (usados.has(masc)) masc = `${masc.slice(0, LARGO_MAXIMO - 8)}#${i}`;
    usados.add(masc);
    aOriginal.set(masc, original);
    return masc;
  });
  return { enviados, restaurar: (e) => aOriginal.get(e) ?? e, modificados };
}
