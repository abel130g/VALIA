import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error(
    "No se encontró GEMINI_API_KEY en el archivo .env"
  );
}

const genAI = new GoogleGenerativeAI(apiKey);

const model = genAI.getGenerativeModel({
  model: "gemini-3.1-flash-lite"
});

async function generarConReintentos(
  contenido: Parameters<typeof model.generateContent>[0]
) {
  for (let intento = 0; intento < 3; intento++) {
    try {
      return await model.generateContent(contenido);
    } catch (error: any) {
      if (error?.status !== 503 || intento === 2) throw error;

      const esperaMs = 1000 * 2 ** intento + Math.random() * 500;
      await new Promise(resolve => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error("No se pudo obtener respuesta de Gemini.");
}

/**
 * ============================================================
 * MAPEO DE COLUMNAS
 * ============================================================
 *
 * Esta interfaz representa el resultado de Gemini cuando recibe
 * los encabezados de un Excel/CSV.
 *
 * IMPORTANTE:
 * Aquí NO se extraen trabajadores.
 * Aquí NO se validan trabajadores.
 * Aquí solamente se identifica qué columna corresponde
 * a cada campo SIPE.
 */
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

/**
 * ============================================================
 * ERROR DE EXTRACCIÓN
 * ============================================================
 */

export interface ErrorExtraccion {
  tipo: string;
  pagina: number | null;
  trabajador: number | null;
  campo: string | null;
  mensaje: string;
}

/**
 * ============================================================
 * RESULTADO DE EXTRACCIÓN DE PDF
 * ============================================================
 */

export interface ResultadoExtraccion {
  esPlanilla: boolean;
  paginasProcesadas: number;
  trabajadores: MapeoSIPE[];
  errores: ErrorExtraccion[];
}

/**
 * ============================================================
 * MAPEAR COLUMNAS DE EXCEL / CSV
 * ============================================================
 *
 * Gemini recibe solamente los encabezados.
 *
 * Ejemplo:
 *
 * [
 *   "Cédula",
 *   "Nombre completo",
 *   "Seguro Social",
 *   "Salario"
 * ]
 *
 * Y devuelve:
 *
 * {
 *   numeroDocumento: "Cédula",
 *   nombre: "Nombre completo",
 *   apellido: "Nombre completo",
 *   numeroSeguroSocial: "Seguro Social",
 *   sueldo: "Salario"
 * }
 *
 * El normalizador posteriormente se encarga de separar
 * nombre y apellido cuando provienen de una misma columna.
 */
export async function mapearColumnasConGemini(
  encabezados: string[]
): Promise<MapeoSIPE> {

  const prompt = `
Eres el módulo de INTERPRETACIÓN DE ENCABEZADOS de planillas de VALIA.

Tu función es identificar qué encabezado recibido corresponde a cada
campo utilizado por SIPE.

IMPORTANTE:

- Solo puedes utilizar encabezados que realmente estén presentes
  en la lista recibida.
- No inventes encabezados.
- No inventes campos.
- No extraigas trabajadores.
- No valides los datos de los trabajadores.
- No normalices valores.
- No cambies los nombres de los encabezados recibidos.
- Si no existe un encabezado equivalente, devuelve null.

Una empresa puede enviar su planilla con nombres de columnas diferentes.

Por ejemplo:

"CEDULA"
"CÉDULA"
"DOCUMENTO"
"IDENTIFICACIÓN"
"NÚMERO DE DOCUMENTO"

pueden representar:

"numeroDocumento"

Siempre debes elegir el encabezado más adecuado basándote en
su significado.

==================================================
ENCABEZADOS RECIBIDOS
==================================================

${JSON.stringify(encabezados, null, 2)}

==================================================
CAMPOS SIPE
==================================================

- tipoDocumento
- numeroDocumento
- numeroSeguroSocial
- nombre
- apellido
- nombreCompleto
- sueldo
- horasExtras
- impuestoSobreRenta
- decimoTercerMes
- vacaciones
- comisiones
- bonificaciones
- combustible
- dieta
- salarioEnEspecie
- viaticos
- gastoRepresentacion
- impuestoSobreRentaGastoRepresentacion
- decimoTercerMesGastoRepresentacion
- primasProduccion
- dividendo
- participacionBeneficioIngresos
- gratificacionAguinaldo
- preaviso
- indemnizacion

==================================================
REGLAS
==================================================

1. Usa únicamente encabezados que existan en la lista recibida.

2. No inventes nombres de columnas.

3. Si no existe una columna equivalente, utiliza null.

4. Si existe una columna de nombre completo, por ejemplo:

   "NOMBRE COMPLETO"
   "NOMBRE DEL TRABAJADOR"
   "NOMBRE Y APELLIDO"
   "EMPLEADO"
   "TRABAJADOR"

   o una columna equivalente que claramente contenga el nombre
   completo del trabajador:

   utiliza esa columna como fuente de nombre y apellido.

5. Cuando nombre y apellido provengan de una misma columna,
   asigna esa columna tanto a:

   "nombre"

   como a:

   "apellido"

   El normalizador será responsable de separar posteriormente
   el nombre y el apellido.

6. Si existen columnas separadas para nombre y apellido,
   utiliza cada columna correspondiente.

7. Nunca dejes únicamente "nombreCompleto" como sustituto de
   nombre y apellido cuando SIPE requiere ambos campos.

8. "nombreCompleto" puede utilizarse como referencia de la
   columna original.

9. Si existe una columna de nombre completo, puedes asignarla:

   "nombre": "NOMBRE COMPLETO"
   "apellido": "NOMBRE COMPLETO"
   "nombreCompleto": "NOMBRE COMPLETO"

10. Los siguientes encabezados pueden representar
    "numeroDocumento":

    "CEDULA"
    "CÉDULA"
    "DOCUMENTO"
    "IDENTIFICACIÓN"
    "IDENTIFICACION"
    "NÚMERO DE DOCUMENTO"
    "NUMERO DE DOCUMENTO"

11. Los siguientes encabezados pueden representar
    "numeroSeguroSocial":

    "SEGURO SOCIAL"
    "NÚMERO DE SEGURO SOCIAL"
    "NUMERO DE SEGURO SOCIAL"
    "NSS"
    "CSS"
    "SEGURO"

12. Los siguientes encabezados pueden representar "sueldo":

    "SALARIO"
    "SUELDO"
    "SALARIO MENSUAL"
    "SALARIO DEVENGADO"

13. No confundas aportes patronales con sueldo.

14. No confundas descuentos CSS con impuesto sobre la renta.

15. No confundas número de seguro social con número de documento.

16. No confundas sueldo con total a pagar.

17. No confundas sueldo con salario neto.

18. No confundas sueldo con descuentos.

19. Si existen varias columnas que podrían representar el mismo campo,
    selecciona la que tenga mayor correspondencia semántica.

20. No realices cálculos.

21. No leas valores de trabajadores.

22. No inventes valores.

23. Devuelve exclusivamente JSON válido.

==================================================
FORMATO DE RESPUESTA
==================================================

{
  "tipoDocumento": null,
  "numeroDocumento": null,
  "numeroSeguroSocial": null,
  "nombre": null,
  "apellido": null,
  "nombreCompleto": null,
  "sueldo": null,
  "horasExtras": null,
  "impuestoSobreRenta": null,
  "decimoTercerMes": null,
  "vacaciones": null,
  "comisiones": null,
  "bonificaciones": null,
  "combustible": null,
  "dieta": null,
  "salarioEnEspecie": null,
  "viaticos": null,
  "gastoRepresentacion": null,
  "impuestoSobreRentaGastoRepresentacion": null,
  "decimoTercerMesGastoRepresentacion": null,
  "primasProduccion": null,
  "dividendo": null,
  "participacionBeneficioIngresos": null,
  "gratificacionAguinaldo": null,
  "preaviso": null,
  "indemnizacion": null
}
`;
  const result = await generarConReintentos(prompt);

  let respuesta = result.response.text().trim();

  // Eliminar posibles bloques Markdown
  respuesta = respuesta
    .replace(/^```json/i, "")
    .replace(/^```/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const resultado = JSON.parse(respuesta);

    return resultado as MapeoSIPE;

  } catch {
    throw new Error(
      "Gemini no devolvió un JSON válido para el mapeo de columnas: " +
      respuesta
    );
  }
}

/**
 * ============================================================
 * EXTRAER INFORMACIÓN DE PDF
 * ============================================================
 *
 * Gemini recibe TODO el texto del PDF.
 *
 * Su responsabilidad es:
 *
 * 1. Leer todas las páginas.
 * 2. Determinar si realmente parece una planilla.
 * 3. Extraer todos los trabajadores.
 * 4. Mantener datos faltantes como null.
 * 5. No inventar información.
 * 6. No eliminar trabajadores.
 * 7. Reportar errores de extracción.
 *
 * La validación real se hará posteriormente.
 */
export async function extraerPDFConGemini(
  buffer: Buffer
): Promise<ResultadoExtraccion> {
  const prompt = `
Eres el módulo de EXTRACCIÓN DE INFORMACIÓN de VALIA.

Recibirás un archivo PDF que puede contener una planilla laboral.

Tu función es leer completamente el documento y extraer la información
de los trabajadores que aparezca en él.

IMPORTANTE:

NO eres el módulo de normalización.
NO eres el módulo final de validación.
NO debes corregir datos.
NO debes inventar datos.
NO debes convertir datos dudosos en valores válidos.
NO debes eliminar trabajadores porque tengan información incorrecta.

Tu trabajo es EXTRAER y REPORTAR.

==================================================
1. IDENTIFICAR SI EL DOCUMENTO ES UNA PLANILLA
==================================================

Analiza todo el documento.

Determina si contiene información correspondiente a una planilla laboral.

Una planilla normalmente contiene:
- trabajadores
- identificación
- seguro social
- nombres
- salarios
- remuneraciones
- conceptos salariales
- conceptos laborales

Si el documento NO corresponde a una planilla laboral:
- "esPlanilla" debe ser false
- "trabajadores" debe ser []
- Agrega un error de tipo "DOCUMENTO_NO_PLANILLA"

==================================================
2. LEER TODO EL DOCUMENTO
==================================================

El documento puede tener UNA O VARIAS PÁGINAS.
DEBES analizar todas las páginas.
No te detengas después de encontrar los primeros trabajadores.

Si una tabla continúa en otra página, debes continuar extrayendo
sus trabajadores.

No confundas encabezados repetidos con trabajadores.
No confundas filas de totales con trabajadores.
No confundas subtotales con trabajadores.

==================================================
3. CAMPOS A EXTRAER
==================================================

- tipoDocumento
- numeroDocumento
- numeroSeguroSocial
- nombre
- apellido
- nombreCompleto
- sueldo
- horasExtras
- impuestoSobreRenta
- decimoTercerMes
- vacaciones
- comisiones
- bonificaciones
- combustible
- dieta
- salarioEnEspecie
- viaticos
- gastoRepresentacion
- impuestoSobreRentaGastoRepresentacion
- decimoTercerMesGastoRepresentacion
- primasProduccion
- dividendo
- participacionBeneficioIngresos
- gratificacionAguinaldo
- preaviso
- indemnizacion

==================================================
4. NO INVENTAR INFORMACIÓN
==================================================

Si un dato NO aparece en el documento: utiliza null.

Nunca inventes números de documento, NSS, nombres, apellidos,
salarios, horas, impuestos, bonificaciones, comisiones, ni ningún
otro dato.

NO conviertas automáticamente un dato faltante en 0.
Si no hay horas extras: "horasExtras": null (NO 0).

==================================================
5. CONSERVAR DATOS DUDOSOS
==================================================

Si encuentras un valor extraño, incompleto o posiblemente incorrecto,
NO lo corrijas. Extrae el valor tal como aparece.

El validador posterior determinará si cumple o no.

==================================================
6. NOMBRES Y APELLIDOS
==================================================

MUY IMPORTANTE — lee con cuidado:

Los PDFs pueden tener las columnas muy juntas. Es común que el nombre
y el apellido aparezcan pegados sin espacio, o que los apellidos
compuestos tengan espacios internos.

DEBES respetar los espacios del documento original.

Si el documento muestra claramente:
- Columna "Nombre" → extrae ese valor en "nombre"
- Columna "Apellido" → extrae ese valor en "apellido"

Si el documento tiene UNA sola columna con el nombre completo:
- extrae el valor en "nombreCompleto"
- y también intenta separar en "nombre" y "apellido"

NO cortes palabras por la mitad.
NO pegues palabras que estaban separadas.
NO adivines dónde termina una palabra.

Si ves "RRES EZ TO" eso NO es un apellido válido — significa que
la lectura fue mala. En ese caso pon "apellido": null.

Si ves "GABRI HERRE IO RIOS ANTON DO" eso NO es un nombre válido —
significa que la lectura fue mala. En ese caso pon "nombre": null
y "nombreCompleto" con el texto tal cual aparece.

==================================================
7. DOCUMENTOS
==================================================

Extrae el tipo y número de documento tal como aparecen.

Tipos válidos:
"Cédula"
"Cédula de Extranjero (E)"
"Naturalizado (N)"
"Panameño en el Extranjero (PE)"
"Pasaporte"

Si aparece un valor desconocido, consérvalo tal cual.
El validador decidirá.

==================================================
8. VALORES MONETARIOS
==================================================

Extrae los valores monetarios tal como aparecen.
NO hagas cálculos.
NO sumes conceptos.
NO cambies un salario.

NO confundas sueldo con descuentos, aportes patronales,
impuesto sobre la renta, total de deducciones o total a pagar.

==================================================
9. NSS
==================================================

El número de seguro social en Panamá tiene entre 8 y 10 dígitos,
SIN guiones.

Si el documento tiene el NSS junto con otros números, extrae solo
el NSS.

NO confundas el NSS con el número de documento.

==================================================
10. ERRORES DE EXTRACCIÓN
==================================================

Si detectas problemas de lectura (texto ilegible, columnas mezcladas,
valores ambiguos), agrega un error con esta forma:

{
  "tipo": "EXTRACCION_INCOMPLETA",
  "pagina": 1,
  "trabajador": 1,
  "campo": "nombre",
  "mensaje": "El nombre aparece cortado o mezclado con otras columnas."
}

==================================================
11. NO ELIMINAR TRABAJADORES
==================================================

Aunque un trabajador tenga campos nulos, devuélvelo.
El validador posterior decidirá.

==================================================
12. FORMATO DE RESPUESTA
==================================================

Devuelve ÚNICAMENTE JSON válido. Sin markdown, sin explicaciones.

{
  "esPlanilla": true,
  "paginasProcesadas": 1,
  "trabajadores": [
    {
      "tipoDocumento": "Cédula",
      "numeroDocumento": "8-123-4567",
      "numeroSeguroSocial": "123456789",
      "nombre": "Juan",
      "apellido": "Pérez",
      "nombreCompleto": null,
      "sueldo": "1500.00",
      "horasExtras": null,
      "impuestoSobreRenta": null,
      "decimoTercerMes": null,
      "vacaciones": null,
      "comisiones": null,
      "bonificaciones": null,
      "combustible": null,
      "dieta": null,
      "salarioEnEspecie": null,
      "viaticos": null,
      "gastoRepresentacion": null,
      "impuestoSobreRentaGastoRepresentacion": null,
      "decimoTercerMesGastoRepresentacion": null,
      "primasProduccion": null,
      "dividendo": null,
      "participacionBeneficioIngresos": null,
      "gratificacionAguinaldo": null,
      "preaviso": null,
      "indemnizacion": null
    }
  ],
  "errores": []
}
`;

  const result = await generarConReintentos([
  { text: prompt },
  {
    inlineData: {
      mimeType: "application/pdf",
      data: buffer.toString("base64")
    }
  }
  ]);

  let respuesta = result.response.text().trim();

  respuesta = respuesta
    .replace(/^```json/i, "")
    .replace(/^```/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(respuesta) as ResultadoExtraccion;
  } catch {
    throw new Error(
      "Gemini no devolvió un JSON válido para el PDF: " + respuesta
    );
  }
}