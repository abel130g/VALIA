// ============================================================
// VALIA · Sprint 5 · Pruebas de seguridad e integridad (HU-06 / HU-08)
// Responsable: Wanytchy Joseph (Seguridad)
//
// Uso (con el servidor corriendo, desde la raíz del repo):
//   node pruebas-seguridad/pruebas-sprint5.mjs
//
// Variables opcionales:
//   VALIA_URL      (default http://localhost:3000)
//   USUARIO_A / CLAVE_A   usuario de la organización dueña
//   USUARIO_B / CLAVE_B   usuario de OTRA organización (prueba IDOR)
//   STORAGE_DIR    (default storage) carpeta donde se guardan los originales
//   KIT            carpeta de objetos-ataque (generar con generar-pruebas.mjs)
//
// Genera pruebas-seguridad/resultados-sprint5.json y .md como evidencia.
// ============================================================
import { readFileSync, writeFileSync, appendFileSync, copyFileSync, renameSync, existsSync, unlinkSync } from "fs";
import path from "path";

const BASE = process.env.VALIA_URL || "http://localhost:3000";
const A = { email: process.env.USUARIO_A || "carlos@tecnologiaistmena.com", password: process.env.CLAVE_A || "Valia123!" };
const Bu = { email: process.env.USUARIO_B || "", password: process.env.CLAVE_B || "Valia123!" };
const ORIGINALES = path.resolve(process.env.STORAGE_DIR || "storage", "originales");
const KIT = [process.env.KIT, "pruebas-seguridad/objetos-ataque", "objetos-ataque"].filter(Boolean).map((p) => path.resolve(p)).find((p) => existsSync(p)) || path.resolve("objetos-ataque");

const resultados = [];
const FUGAS = /(node_modules|at [\w.<>]+ \(|\\src\\|\/src\/|SELECT |INSERT |syntax error|invalid input syntax|pg_|stack|GEMINI|AIza|\.env)/i;

function registrar(id, categoria, caso, esperado, obtenido, ok, nota = "") {
  resultados.push({ id, categoria, caso, esperado, obtenido, resultado: ok ? "PASSED" : "FAILED", nota });
  console.log(`${ok ? "✔ PASSED" : "✖ FAILED"}  ${id}  ${caso}  → ${obtenido}${nota ? "  (" + nota + ")" : ""}`);
}

async function pedir(ruta, { metodo = "GET", cookie, json, form, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  let body;
  if (json !== undefined) { h["Content-Type"] = "application/json"; body = typeof json === "string" ? json : JSON.stringify(json); }
  if (form) body = form;
  const r = await fetch(BASE + ruta, { method: metodo, headers: h, body, redirect: "manual" });
  const texto = await r.text();
  let datos = null; try { datos = JSON.parse(texto); } catch {}
  return { status: r.status, texto, datos, setCookie: r.headers.get("set-cookie") };
}

async function login(u) {
  const r = await pedir("/api/auth/login", { metodo: "POST", json: u });
  if (r.status !== 200 || !r.setCookie) throw new Error(`No se pudo iniciar sesión con ${u.email}: HTTP ${r.status}`);
  return r.setCookie.split(";")[0];
}

function archivo(nombre, tipo = "text/csv", contenido) {
  const buf = contenido ?? readFileSync(path.join(KIT, nombre));
  const fd = new FormData();
  fd.append("archivo", new Blob([buf], { type: tipo }), nombre);
  return fd;
}

const sinFuga = (r) => !FUGAS.test(r.texto);

async function main() {
  console.log(`\nVALIA · Pruebas Sprint 5 contra ${BASE}\n`);
  const cA = await login(A);

  // ---------------------------------------------------------- HU-08 INTEGRIDAD
  const sub = await pedir("/api/planillas", { metodo: "POST", cookie: cA, form: archivo("planilla_ok.csv") });
  const id = sub.datos?.id;
  registrar("I-01", "Integridad (HU-08)", "Carga de planilla genera registro con huella", "id UUID", id ? "id " + id.slice(0, 8) + "…" : "HTTP " + sub.status, !!id);
  if (!id) throw new Error("No se pudo cargar la planilla base: " + sub.texto.slice(0, 200));

  const ruta = path.join(ORIGINALES, id);
  const respaldo = ruta + ".respaldo";
  let d = await pedir(`/api/planillas/${id}`, { cookie: cA });
  registrar("I-02", "Integridad (HU-08)", "Planilla recién cargada se reporta íntegra", "VERIFICADA", d.datos?.planilla?.integridad?.estado ?? "HTTP " + d.status, d.datos?.planilla?.integridad?.estado === "VERIFICADA");

  const hayDisco = existsSync(ruta);
  registrar("I-03", "Integridad (HU-08)", "El original se guarda con nombre UUID (no el del usuario)", "storage/originales/<uuid>", hayDisco ? "existe" : "no encontrado en " + ORIGINALES, hayDisco);

  if (hayDisco) {
    copyFileSync(ruta, respaldo);
    // Alteración: un atacante cambia un sueldo directamente en el archivo guardado
    const orig = readFileSync(ruta, "utf8");
    writeFileSync(ruta, orig.replace("1000", "9000"));
    d = await pedir(`/api/planillas/${id}`, { cookie: cA });
    registrar("I-04", "Integridad (HU-08)", "Modificar un monto en el archivo original es detectado", "ALTERADA", d.datos?.planilla?.integridad?.estado ?? "HTTP " + d.status, d.datos?.planilla?.integridad?.estado === "ALTERADA");

    const lista = await pedir(`/api/planillas`, { cookie: cA });
    const enLista = JSON.stringify(lista.datos || {}).includes('"ALTERADA"');
    registrar("I-05", "Integridad (HU-08)", "El historial también muestra la alteración", "ALTERADA en listado", enLista ? "ALTERADA" : "no aparece", enLista);

    let r = await pedir(`/api/planillas/${id}/descargar`, { cookie: cA });
    registrar("I-06", "Integridad (HU-08)", "Descargar una planilla alterada se bloquea", "409 INTEGRIDAD_ALTERADA", `${r.status} ${r.datos?.codigo ?? ""}`, r.status === 409);
    r = await pedir(`/api/planillas/${id}/empleados/0`, { metodo: "PATCH", cookie: cA, json: { campo: "nombre", valor: "PEDRO" } });
    registrar("I-07", "Integridad (HU-08)", "Editar una planilla alterada se bloquea", "409", `${r.status} ${r.datos?.codigo ?? ""}`, r.status === 409);

    // Un solo byte agregado al final (alteración mínima)
    copyFileSync(respaldo, ruta); appendFileSync(ruta, " ");
    d = await pedir(`/api/planillas/${id}`, { cookie: cA });
    registrar("I-08", "Integridad (HU-08)", "Alteración mínima (1 byte) también se detecta", "ALTERADA", d.datos?.planilla?.integridad?.estado ?? "HTTP " + d.status, d.datos?.planilla?.integridad?.estado === "ALTERADA");

    // Archivo borrado del disco
    renameSync(ruta, ruta + ".oculto");
    d = await pedir(`/api/planillas/${id}`, { cookie: cA });
    registrar("I-09", "Integridad (HU-08)", "Si el original desaparece, no se reporta como íntegro", "ALTERADA", d.datos?.planilla?.integridad?.estado ?? "HTTP " + d.status, d.datos?.planilla?.integridad?.estado === "ALTERADA");
    renameSync(ruta + ".oculto", ruta);

    // Restaurar el original exacto
    copyFileSync(respaldo, ruta);
    d = await pedir(`/api/planillas/${id}`, { cookie: cA });
    registrar("I-10", "Integridad (HU-08)", "Al restaurar el original vuelve a ser íntegra", "VERIFICADA", d.datos?.planilla?.integridad?.estado ?? "HTTP " + d.status, d.datos?.planilla?.integridad?.estado === "VERIFICADA");
  }

  // ---------------------------------------------------------- CONTROL DE ACCESO
  let r = await pedir(`/api/planillas/${id}`);
  registrar("A-01", "Control de acceso", "Consultar sin sesión", "401", String(r.status), r.status === 401);
  r = await pedir(`/api/planillas/${id}`, { cookie: cA.replace(/=(.)/, (m, c) => "=" + (c === "a" ? "b" : "a")) });
  registrar("A-02", "Control de acceso", "Cookie de sesión manipulada", "401", String(r.status), r.status === 401);
  r = await pedir(`/api/planillas/${id}`, { cookie: "valia_sid=" + "0".repeat(64) });
  registrar("A-03", "Control de acceso", "Token de sesión inventado", "401", String(r.status), r.status === 401);

  if (Bu.email) {
    const cB = await login(Bu);
    for (const [cid, caso, metodo, sufijo, body] of [
      ["A-04", "Otra organización consulta la planilla (IDOR)", "GET", "", undefined],
      ["A-05", "Otra organización descarga la planilla", "GET", "/descargar", undefined],
      ["A-06", "Otra organización edita un empleado", "PATCH", "/empleados/0", { campo: "nombre", valor: "HACK" }],
      ["A-07", "Otra organización elimina la planilla", "DELETE", "", undefined],
    ]) {
      r = await pedir(`/api/planillas/${id}${sufijo}`, { metodo, cookie: cB, json: body });
      registrar(cid, "Control de acceso", caso, "404", String(r.status), r.status === 404);
    }
    d = await pedir(`/api/planillas/${id}`, { cookie: cA });
    const intacta = d.status === 200 && d.datos?.planilla?.empleados?.[0]?.nombre !== "HACK";
    registrar("A-08", "Control de acceso", "La planilla sigue intacta para su dueño", "200 sin cambios", d.status + (intacta ? " intacta" : " MODIFICADA"), intacta);
    r = await pedir(`/api/planillas`, { cookie: cB });
    const fuga = JSON.stringify(r.datos || {}).includes(id);
    registrar("A-09", "Control de acceso", "El historial de otra organización no la muestra", "no aparece", fuga ? "APARECE" : "no aparece", !fuga);
  } else {
    console.log("  (A-04…A-09 omitidas: define USUARIO_B con un usuario de otra organización)");
  }

  // ---------------------------------------------------------- MANIPULACIÓN DE PARÁMETROS
  for (const [cid, caso, idMal] of [
    ["P-01", "Path traversal en el id", "..%2F..%2Fpackage"],
    ["P-02", "Inyección SQL en el id", "1'%20OR%20'1'%3D'1"],
    ["P-03", "Id que no es UUID", "abc"],
  ]) {
    r = await pedir(`/api/planillas/${idMal}`, { cookie: cA });
    registrar(cid, "Manipulación de parámetros", caso, "404 sin detalles internos", String(r.status) + (sinFuga(r) ? "" : " CON FUGA"), r.status === 404 && sinFuga(r), r.status === 500 ? "responde 500" : "");
  }
  for (const [cid, caso, ind] of [["P-04", "Índice de empleado negativo", "-1"], ["P-05", "Índice fuera de rango", "9999"], ["P-06", "Índice no numérico", "abc"]]) {
    r = await pedir(`/api/planillas/${id}/empleados/${ind}`, { metodo: "PATCH", cookie: cA, json: { campo: "nombre", valor: "X" } });
    registrar(cid, "Manipulación de parámetros", caso, "400", String(r.status), r.status === 400);
  }
  for (const [cid, caso, campo] of [["P-07", "Editar un campo no permitido (organizacionId)", "organizacionId"], ["P-08", "Prototype pollution (__proto__)", "__proto__"]]) {
    r = await pedir(`/api/planillas/${id}/empleados/0`, { metodo: "PATCH", cookie: cA, json: { campo, valor: "x" } });
    registrar(cid, "Manipulación de parámetros", caso, "400", String(r.status), r.status === 400);
  }

  // ---------------------------------------------------------- PAYLOADS MALICIOSOS
  // Un valor peligroso no debe llegar limpio al sistema: o se rechaza (400) o queda
  // marcado como error de validación y la planilla no se puede descargar.
  for (const [cid, caso, campo, valor] of [
    ["S-01", "XSS en el nombre de un empleado", "nombre", "<script>alert(1)</script>"],
    ["S-02", "Fórmula de Excel en el nombre", "nombre", '=HYPERLINK("http://x")'],
    ["S-03", "Inyección SQL en el nombre", "nombre", "PEREZ'; DROP TABLE valia.planillas;--"],
    ["S-04", "Texto malicioso en un monto", "sueldo", "1000; rm -rf /"],
  ]) {
    r = await pedir(`/api/planillas/${id}/empleados/0`, { metodo: "PATCH", cookie: cA, json: { campo, valor } });
    const marcado = r.status === 200 && (r.datos?.planilla?.errores || []).some((e) => e.campo === campo);
    const desc = marcado ? await pedir(`/api/planillas/${id}/descargar`, { cookie: cA }) : null;
    const neutralizado = r.status === 400 || (marcado && desc.status !== 200);
    registrar(cid, "Payloads (HU-06)", caso, "rechazado o marcado como error y sin descarga",
      r.status === 400 ? "400 rechazado" : marcado ? `marcado como error · descarga ${desc.status}` : `${r.status} ACEPTADO SIN ERROR`, neutralizado);
  }
  r = await pedir(`/api/planillas`, { cookie: cA });
  registrar("S-09", "Payloads (HU-06)", "La tabla de planillas sigue existiendo tras el intento de SQLi", "200", String(r.status), r.status === 200);
  r = await pedir(`/api/planillas/${id}/empleados/0`, { metodo: "PATCH", cookie: cA, json: { campo: "nombre", valor: "JOSÉ ÑÁÑEZ" } });
  registrar("S-05", "Payloads (HU-06)", "Nombre legítimo con tildes y Ñ se conserva", "200", String(r.status), r.status === 200);

  for (const [cid, caso, nombre, tipo, esperado] of [
    ["S-06", "Ejecutable disfrazado de .csv", "ejecutable_disfrazado.csv", "text/csv", 415],
    ["S-07", "Archivo .exe", "no_permitido.exe", "application/x-msdownload", 400],
    ["S-08", "CSV con 60 000 filas (DoS)", "muchas_filas.csv", "text/csv", 413],
  ]) {
    if (!existsSync(path.join(KIT, nombre))) { console.log(`  (${cid} omitida: falta ${nombre}; corre generar-pruebas.mjs)`); continue; }
    r = await pedir("/api/planillas", { metodo: "POST", cookie: cA, form: archivo(nombre, tipo) });
    registrar(cid, "Payloads (HU-06)", caso, String(esperado), String(r.status), r.status === esperado);
  }

  // ---------------------------------------------------------- ERRORES DEL SERVIDOR
  r = await pedir("/api/auth/login", { metodo: "POST", json: "{malformado" });
  registrar("E-01", "Errores seguros", "JSON malformado en el login", "4xx sin traza", String(r.status) + (sinFuga(r) ? "" : " CON FUGA"), r.status >= 400 && r.status < 500 && sinFuga(r));
  r = await pedir("/api/auth/login", { metodo: "POST", json: { email: "' OR 1=1--", password: "x" } });
  registrar("E-02", "Errores seguros", "Inyección SQL en el login", "401", String(r.status), r.status === 401 && sinFuga(r));
  r = await pedir("/api/auth/login", { metodo: "POST", json: { email: ["a"], password: { $ne: 1 } } });
  registrar("E-03", "Errores seguros", "Tipos inesperados en el login", "400", String(r.status), r.status === 400);

  const victima = { email: "fuerza.bruta@prueba.com", password: "mala" };
  let ultimo = 0;
  for (let i = 0; i < 6; i++) ultimo = (await pedir("/api/auth/login", { metodo: "POST", json: victima })).status;
  registrar("E-04", "Errores seguros", "6 intentos fallidos de login seguidos", "429 bloqueado", String(ultimo), ultimo === 429);

  // ---------------------------------------------------------- RESUMEN
  const ok = resultados.filter((x) => x.resultado === "PASSED").length;
  console.log(`\nResultado: ${ok}/${resultados.length} PASSED\n`);
  const fecha = new Date().toISOString();
  writeFileSync("pruebas-seguridad/resultados-sprint5.json", JSON.stringify({ fecha, base: BASE, total: resultados.length, passed: ok, resultados }, null, 2));
  const md = [`# Resultados pruebas de seguridad · Sprint 5`, ``, `Fecha: ${fecha} · Servidor: ${BASE} · **${ok}/${resultados.length} PASSED**`, ``,
    `| ID | Categoría | Caso | Esperado | Obtenido | Resultado |`, `|---|---|---|---|---|---|`,
    ...resultados.map((x) => `| ${x.id} | ${x.categoria} | ${x.caso} | ${x.esperado} | ${x.obtenido}${x.nota ? " (" + x.nota + ")" : ""} | ${x.resultado} |`)].join("\n");
  writeFileSync("pruebas-seguridad/resultados-sprint5.md", md + "\n");
  if (existsSync(respaldo)) unlinkSync(respaldo);
}

main().catch((e) => { console.error("\nError ejecutando las pruebas:", e.message); process.exit(1); });
