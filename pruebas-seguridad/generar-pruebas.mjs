// ============================================================
// Generador de archivos de PRUEBA DE SEGURIDAD para VALIA
// ============================================================
// Uso (desde la raíz del repo):  node pruebas-seguridad/generar-pruebas.mjs
// Crea pruebas-seguridad/objetos-ataque con todos los archivos (ignorada por git).
// No necesita instalar nada (Node puro).
// ============================================================
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("./objetos-ataque/", import.meta.url));
mkdirSync(DIR, { recursive: true });
const w = (nombre, contenido) => {
  writeFileSync(`${DIR}/${nombre}`, contenido);
  const kb = (Buffer.byteLength(contenido) / 1024).toFixed(0);
  console.log(`  creado  ${nombre.padEnd(34)} ${kb} KB`);
};

const CABECERA =
  "Tipo de Documento,Número de Documento,Número de Seguro Social,Nombre,Apellido,Sueldo\n";
const FILA = "Cédula,8-123-4567,811234567,JUAN,PEREZ,1000\n";

console.log("Generando archivos de ataque en", DIR, "...\n");

// 1) Planilla válida (línea base: debe procesarse bien)
w("planilla_ok.csv", "﻿" + CABECERA + FILA.repeat(5));

// 2) Ejecutable disfrazado de CSV (bytes MZ = .exe de Windows)
w("ejecutable_disfrazado.csv", Buffer.concat([
  Buffer.from("MZ"), Buffer.from([0x90, 0x00, 0x03, 0x00]),
  Buffer.from("Este archivo dice .csv pero por dentro es un ejecutable")
]));

// 3) Archivo no permitido por extensión (.exe)
w("no_permitido.exe", Buffer.concat([
  Buffer.from("MZ"), Buffer.from([0x90, 0x00]), Buffer.from("binario falso")
]));

// 4) Documento de Word disfrazado (zip con word/, no es planilla)
w("no_permitido.docx", Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....word/document.xml....")
]));

// 5) Demasiadas filas (formato válido, ~2 MB, 60 000 filas) -> DoS
w("muchas_filas.csv", "﻿" + CABECERA + FILA.repeat(60000));

// 6) Pesado > 5 MB (lo bloquea el frontend; el backend lo acepta) ~6 MB
w("pesado_6mb.csv", "﻿" + CABECERA + FILA.repeat(150000));

// 7) Enorme > 15 MB (lo bloquea el backend por tamaño) ~16 MB
w("enorme_16mb.csv", "﻿" + CABECERA + FILA.repeat(400000));

// 8) Inyección de fórmula: nombre que empieza con =  (CSV/Excel injection)
w("inyeccion_formula.csv",
  "﻿" + CABECERA + "Cédula,8-123-4567,811234567,=cmd|'/C calc'!A1,PEREZ,1000\n");

// 9) XSS en un campo de texto (para revisar el dashboard)
w("xss_en_nombre.csv",
  "﻿" + CABECERA + "Cédula,8-123-4567,811234567,<script>alert(1)</script>,PEREZ,1000\n");

console.log("\nListo. Los archivos están en", DIR);
console.log("Para nombres maliciosos y path traversal NO hace falta archivo:");
console.log("se manipulan la URL o el nombre en Burp/curl (ver la guía).");
