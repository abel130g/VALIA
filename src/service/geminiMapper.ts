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

  const result = await model.generateContent(prompt);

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
  textoPDF: string
): Promise<ResultadoExtraccion> {

  const prompt = `
Eres el módulo de EXTRACCIÓN DE INFORMACIÓN de VALIA.

Tu función es leer completamente el documento recibido y extraer la
información de los trabajadores que aparezca en él.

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

Primero analiza TODO el documento.

Determina si contiene información correspondiente a una planilla laboral.

Una planilla normalmente contiene información relacionada con:

- trabajadores
- identificación
- seguro social
- nombres
- salarios
- remuneraciones
- conceptos salariales
- conceptos laborales

Si el documento claramente NO corresponde a una planilla laboral:

- "esPlanilla" debe ser false.
- "trabajadores" debe ser [].
- Debes agregar un error de tipo "DOCUMENTO_NO_PLANILLA".
- No debes intentar convertir facturas, contratos, recibos,
  estados de cuenta u otros documentos en trabajadores.

==================================================
2. LEER TODO EL DOCUMENTO
==================================================

El documento puede tener UNA O VARIAS PÁGINAS.

DEBES analizar todas las páginas antes de generar la respuesta.

No te detengas después de encontrar los primeros trabajadores.

Debes identificar todos los trabajadores que aparezcan en el documento.

Si una tabla continúa en otra página, debes continuar extrayendo
sus trabajadores.

No confundas los encabezados repetidos de las páginas con trabajadores.

No confundas filas de totales con trabajadores.

No confundas subtotales con trabajadores.

INVESTIGA SIGLAS POR EJEMPLO NSS ES NUMERO DE SEGURO SOCIAL, ACUERDATE QUE NO TODO LOS DOCUMENTOS TENDRAN LOS MISMOS DATOS

==================================================
3. EXTRAER LOS DATOS
==================================================

Extrae la información exactamente como aparece en el documento.

Los campos que debemos extraer son:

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

Si un dato NO aparece en el documento:

utiliza null.

Nunca inventes:

- números de documento
- números de seguro social
- nombres
- apellidos
- salarios
- horas
- impuestos
- bonificaciones
- comisiones
- ni ningún otro dato.

NO conviertas automáticamente un dato faltante en 0.

Por ejemplo:

Si el documento no contiene horas extras:

"horasExtras": null

NO:

"horasExtras": 0

El normalizador y los validadores decidirán posteriormente cómo
manejar los valores faltantes.

==================================================
5. CONSERVAR DATOS DUDOSOS
==================================================

Si encuentras un valor que parece extraño, incompleto o posiblemente
incorrecto, NO lo corrijas.

Extrae el valor tal como aparece.

Ejemplo:

Si aparece:

NSS: 12345

devuelve:

"numeroSeguroSocial": "12345"

No debes modificarlo a:

"123456789"

El validador posterior determinará que el valor no cumple las reglas.

==================================================
6. NOMBRES
==================================================

Si el documento tiene columnas separadas:

Nombre
Apellido

extrae cada una por separado.

Si solamente existe:

Nombre Completo

extrae el valor original en:

"nombreCompleto"

Cuando sea posible separar claramente el nombre y apellido,
puedes colocar también:

"nombre"
"apellido"

Sin embargo:

NO inventes la separación.

Si no existe suficiente información para separarlos correctamente,
utiliza null para los campos que no puedan determinarse.

==================================================
7. DOCUMENTOS
==================================================

Extrae el tipo y número de documento tal como aparecen.

Ejemplos posibles de tipo:

"Cédula"

"Cédula de Extranjero (E)"

"Naturalizado (N)"

"Panameño en el Extranjero (PE)"

"Pasaporte"

No cambies un tipo de documento basándote en una suposición.

Si aparece un valor desconocido, consérvalo.

Ejemplo:

"tipoDocumento": "XYZ"

El validador posteriormente determinará si "XYZ" es válido.

==================================================
8. VALORES MONETARIOS
==================================================

Extrae los valores monetarios que aparezcan.

NO hagas cálculos.

NO sumes conceptos.

NO cambies un salario.

NO confundas:

- sueldo
- descuentos
- aportes patronales
- impuesto sobre la renta
- total de deducciones
- total a pagar

Ejemplo:

Sueldo: 1500
Descuento CSS: 100
Total a pagar: 1400

Debes extraer:

"sueldo": "1500"

No debes colocar 1400 como sueldo.

==================================================
9. ERRORES DE EXTRACCIÓN
==================================================

Los errores de extracción son problemas relacionados con la lectura
del documento.

NO utilices esta sección para decidir si un dato cumple o no
las reglas de SIPE.

Ejemplos:

- texto ilegible
- información cortada
- tabla incompleta
- página que no pudo interpretarse
- trabajador que no puede identificarse
- información ambigua por problemas de lectura

Si detectas uno, agrega un error:

{
  "tipo": "EXTRACCION_INCOMPLETA",
  "pagina": 2,
  "trabajador": 5,
  "campo": "numeroSeguroSocial",
  "mensaje": "No fue posible determinar completamente el número de seguro social debido a información ilegible."
}

==================================================
10. CAMPOS FALTANTES
==================================================

NO debes rechazar una planilla solamente porque un trabajador tenga
un campo faltante.

Ejemplo:

100 trabajadores.

99 tienen número de seguro social.

1 trabajador no tiene número de seguro social.

Debes extraer los 100 trabajadores.

El trabajador que no tenga el dato debe tener:

"numeroSeguroSocial": null

El sistema de validación posteriormente determinará que ese trabajador
tiene un error.

NO debes eliminarlo.

NO debes rechazar toda la planilla.

==================================================
11. CAMPOS OBLIGATORIOS
==================================================

Los campos considerados obligatorios para cada trabajador son:

- tipoDocumento
- numeroDocumento
- numeroSeguroSocial
- nombre
- apellido
- sueldo

IMPORTANTE:

Esta lista NO significa que Gemini deba rechazar al trabajador.

Si alguno de estos datos no aparece:

utiliza null.

El validador posterior será responsable de determinar si el trabajador
puede pasar al Excel final para SIPE.

==================================================
12. NO ELIMINAR TRABAJADORES
==================================================

Si un trabajador tiene datos incorrectos, incompletos o faltantes:

NO lo elimines.

Debes devolverlo con la información disponible.

Ejemplo:

{
  "tipoDocumento": "Cédula",
  "numeroDocumento": "8-123-4567",
  "numeroSeguroSocial": null,
  "nombre": "Juan",
  "apellido": "Pérez",
  "nombreCompleto": null,
  "sueldo": "1500"
}

El sistema posterior determinará que ese trabajador tiene un error.

==================================================
13. TOTALES Y ENCABEZADOS
==================================================

NO conviertas en trabajadores:

- Total
- Subtotal
- Total empleados
- Total salarios
- Total deducciones
- Total a pagar
- encabezados
- títulos
- información de la empresa
- períodos
- fechas de generación
- números de página

Solo extrae trabajadores reales.

==================================================
14. PÁGINAS
==================================================

Debes indicar cuántas páginas fueron analizadas.

Si el documento contiene 5 páginas:

"paginasProcesadas": 5

Los errores de extracción deben indicar la página cuando sea posible.

==================================================
15. FORMATO DE RESPUESTA
==================================================

Devuelve ÚNICAMENTE JSON válido.

No agregues explicaciones.

No agregues Markdown.

No utilices bloques de código.

La respuesta debe tener exactamente esta estructura:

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

==================================================
16. EJEMPLO DE UN TRABAJADOR CON INFORMACIÓN FALTANTE
==================================================

Si un trabajador no tiene NSS:

{
  "tipoDocumento": "Cédula",
  "numeroDocumento": "8-123-4567",
  "numeroSeguroSocial": null,
  "nombre": "María",
  "apellido": "López",
  "nombreCompleto": null,
  "sueldo": "1200",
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

NO debes eliminarla.

NO debes inventar un NSS.

NO debes poner 0.

==================================================
17. EJEMPLO DE DOCUMENTO QUE NO ES PLANILLA
==================================================

Si el documento es una factura:

{
  "esPlanilla": false,
  "paginasProcesadas": 1,
  "trabajadores": [],
  "errores": [
    {
      "tipo": "DOCUMENTO_NO_PLANILLA",
      "pagina": 1,
      "trabajador": null,
      "campo": null,
      "mensaje": "El documento no contiene información correspondiente a una planilla laboral."
    }
  ]
}

==================================================
18. INFORMACIÓN DEL DOCUMENTO
==================================================

Analiza TODO el contenido recibido:

${textoPDF}
`;

  const result = await model.generateContent(prompt);

  let respuesta = result.response.text().trim();

  respuesta = respuesta
    .replace(/^```json/i, "")
    .replace(/^```/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const resultado = JSON.parse(respuesta);

    return resultado as ResultadoExtraccion;

  } catch {
    throw new Error(
      "Gemini no devolvió un JSON válido para el PDF: " +
      respuesta
    );
  }
}