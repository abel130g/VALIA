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
  model: "gemini-1.5-pro" // <-- El modelo de mayor razonamiento y precisión
});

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

export async function mapearColumnasConGemini(
  encabezados: string[]
): Promise<MapeoSIPE> {

  const prompt = `
Eres el sistema de interpretación de planillas de VALIA.

Una empresa puede enviar una planilla con una estructura completamente diferente a otra empresa.

Tu trabajo es identificar qué encabezado corresponde a cada campo requerido por SIPE.

ENCABEZADOS RECIBIDOS:

${JSON.stringify(encabezados, null, 2)}

CAMPOS SIPE:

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

REGLAS:

1. Usa únicamente encabezados que realmente existan.
2. No inventes nombres de columnas.
3. Si no existe una columna equivalente, utiliza null.
4. Si existe "NOMBRE COMPLETO", "NOMBRE DEL TRABAJADOR",
   "NOMBRE Y APELLIDO" o equivalente, asígnalo a nombreCompleto.
5. Si existen columnas separadas para nombre y apellido,
   utiliza nombre y apellido.
6. "CEDULA", "CÉDULA", "DOCUMENTO", "NÚMERO DE DOCUMENTO"
   pueden representar numeroDocumento.
7. "SALARIO", "SUELDO", "SALARIO MENSUAL",
   "SALARIO DEVENGADO" pueden representar sueldo.
8. No confundas aportes patronales con sueldo.
9. No confundas descuentos CSS con impuesto sobre la renta.
10. Devuelve exclusivamente JSON válido.

FORMATO:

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

  // Eliminar posibles bloques markdown
  respuesta = respuesta
    .replace(/^```json/i, "")
    .replace(/^```/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(respuesta);
  } catch {
    throw new Error(
      "Gemini no devolvió un JSON válido: " + respuesta
    );
  }
}

export async function extraerPDFConGemini(
  textoPDF: string
): Promise<any[]> {

  const prompt = `
Eres un sistema de extracción de planillas laborales para VALIA.

A continuación recibirás el texto extraído de un PDF.

El PDF puede tener diferentes diseños, nombres de columnas,
encabezados, espacios y orden de información.

Tu trabajo es identificar a cada trabajador y convertirlo
a la estructura requerida por SIPE.

CAMPOS SIPE:

tipoDocumento
numeroDocumento
numeroSeguroSocial
nombre
apellido
sueldo
horasExtras
impuestoSobreRenta
decimoTercerMes
vacaciones
comisiones
bonificaciones
combustible
dieta
salarioEnEspecie
viaticos
gastoRepresentacion
impuestoSobreRentaGastoRepresentacion
decimoTercerMesGastoRepresentacion
primasProduccion
dividendo
participacionBeneficioIngresos
gratificacionAguinaldo
preaviso
indemnizacion

REGLAS:

1. Extrae únicamente información que realmente aparezca.
2. No inventes valores.
3. Si un dato no aparece utiliza null.
4. Si aparece nombre completo, sepáralo en nombre y apellido.
5. Los valores monetarios deben devolverse como números.
6. No confundas deducciones con ingresos.
7. No confundas aportes patronales con sueldo.
8. Ignora filas de totales.
9. Ignora encabezados y metadata que no pertenezcan a empleados.
10. Devuelve únicamente JSON válido.
11. El resultado debe ser un arreglo.

FORMATO:

[
  {
    "tipoDocumento": "Cédula",
    "numeroDocumento": "8-123-4567",
    "numeroSeguroSocial": null,
    "nombre": "Juan Carlos",
    "apellido": "Pérez Rodríguez",
    "sueldo": 1800,
    "horasExtras": 0,
    "impuestoSobreRenta": 0,
    "decimoTercerMes": 0,
    "vacaciones": 0,
    "comisiones": 0,
    "bonificaciones": 0,
    "combustible": 0,
    "dieta": 0,
    "salarioEnEspecie": 0,
    "viaticos": 0,
    "gastoRepresentacion": 0,
    "impuestoSobreRentaGastoRepresentacion": 0,
    "decimoTercerMesGastoRepresentacion": 0,
    "primasProduccion": 0,
    "dividendo": 0,
    "participacionBeneficioIngresos": 0,
    "gratificacionAguinaldo": 0,
    "preaviso": 0,
    "indemnizacion": 0
  }
]

TEXTO DEL PDF:

${textoPDF}
`;

  const result =
    await model.generateContent(prompt);

  let respuesta =
    result.response.text().trim();

  respuesta = respuesta
    .replace(/^```json/i, "")
    .replace(/^```/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(respuesta);
  } catch {
    throw new Error(
      "Gemini no devolvió un JSON válido para el PDF: " +
      respuesta
    );
  }
}
