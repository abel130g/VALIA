/**
 * Pruebas nuevas Sprint 6 · Frontend (Elbis)
 *  - FE-S6-01..06: trazabilidad visible y comprensible (public/trazabilidad.js)
 *  - FE-S6-07..12: mensajes seguros, sin información interna (public/mensajes.js)
 *
 * No requieren PostgreSQL: prueban la lógica pura de presentación.
 */
import test from "node:test";
import assert from "node:assert/strict";

// Los módulos del frontend son JS plano (navegador + Node); se cargan con require.
const Traza = require("../../public/trazabilidad.js");
const Mensajes = require("../../public/mensajes.js");

const base = "2026-10-26T15:00:00.000Z";
const mas = (seg: number) => new Date(new Date(base).getTime() + seg * 1000).toISOString();

const usuario = { usuario_nombres: "Elbis", usuario_apellidos: "Vallejos", tipo_actor: "USUARIO" };

// ------------------------------------------------------------------ trazabilidad

test("FE-S6-01 traduce los tipos de evento a texto entendible y ordena del más reciente al más antiguo", () => {
  const lista = Traza.preparar([
    { id: "1", tipo_evento: "PLANILLA_CARGADA", fecha_evento: base, ...usuario },
    { id: "2", tipo_evento: "ARCHIVO_DESCARGADO", fecha_evento: mas(600), ...usuario },
    { id: "3", tipo_evento: "PLANILLA_CORREGIDA", fecha_evento: mas(300), ...usuario },
  ]);
  assert.deepEqual(lista.map((e: any) => e.titulo), ["Excel SIPE descargado", "Planilla revalidada", "Planilla cargada"]);
  assert.equal(lista[0].actor, "Elbis Vallejos");
});

test("FE-S6-02 CAMPO_CORREGIDO muestra fila y nombre del campo, pero nunca el valor corregido", () => {
  const [ev] = Traza.preparar([{
    id: "1", tipo_evento: "CAMPO_CORREGIDO", fecha_evento: base, ...usuario,
    metadata: { fila: 4, campo: "numeroSeguroSocial", nuevoValor: "123456789" },
  }]);
  assert.equal(ev.detalle, "Fila 4 · Número de Seguro Social");
  const html = Traza.htmlPanel([{ id: "1", tipo_evento: "CAMPO_CORREGIDO", fecha_evento: base, ...usuario,
    metadata: JSON.stringify({ fila: 4, campo: "numeroSeguroSocial", nuevoValor: "123456789" }) }]);
  assert.ok(!html.includes("123456789"), "el valor sensible no debe aparecer en la interfaz");
});

test("FE-S6-03 eventos duplicados casi simultáneos se muestran una sola vez y se prefiere el que tiene usuario", () => {
  const lista = Traza.preparar([
    { id: "a", tipo_evento: "PLANILLA_CARGADA", fecha_evento: base, tipo_actor: "SISTEMA" },
    { id: "b", tipo_evento: "PLANILLA_CARGADA", fecha_evento: mas(1), ...usuario },
  ]);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].actor, "Elbis Vallejos");
  // Caso real observado: otro evento del mismo instante queda entre los dos duplicados
  const intercalado = Traza.preparar([
    { id: "x", tipo_evento: "PLANILLA_CARGADA", fecha_evento: base, ...usuario },
    { id: "y", tipo_evento: "INTEGRIDAD_VERIFICADA", fecha_evento: mas(0.01), tipo_actor: "SISTEMA" },
    { id: "z", tipo_evento: "PLANILLA_CARGADA", fecha_evento: mas(0.012), ...usuario },
  ]);
  assert.deepEqual(intercalado.map((e: any) => e.tipo).sort(), ["INTEGRIDAD_VERIFICADA", "PLANILLA_CARGADA"]);
  // Dos correcciones distintas NO se fusionan
  const dos = Traza.preparar([
    { id: "c", tipo_evento: "CAMPO_CORREGIDO", fecha_evento: base, ...usuario, metadata: { fila: 2, campo: "sueldo" } },
    { id: "d", tipo_evento: "CAMPO_CORREGIDO", fecha_evento: mas(2), ...usuario, metadata: { fila: 3, campo: "sueldo" } },
  ]);
  assert.equal(dos.length, 2);
});

test("FE-S6-04 CAMBIO_ESTADO técnico y eventos con fecha inválida no se muestran", () => {
  const lista = Traza.preparar([
    { id: "1", tipo_evento: "CAMBIO_ESTADO", fecha_evento: base },
    { id: "2", tipo_evento: "PLANILLA_CARGADA", fecha_evento: "no-es-fecha" },
    { id: "3", tipo_evento: "INTEGRIDAD_ALTERADA", fecha_evento: base, tipo_actor: "SISTEMA" },
  ]);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].tono, "alerta");
  assert.equal(lista[0].actor, "Sistema VALIA");
});

test("FE-S6-05 el panel escapa HTML de nombres y descripciones (sin XSS)", () => {
  const html = Traza.htmlPanel([{ id: "1", tipo_evento: "OTRO_EVENTO", fecha_evento: base,
    usuario_nombres: "<img src=x onerror=alert(1)>", tipo_actor: "USUARIO" }]);
  assert.ok(!html.includes("<img"), "no debe inyectar etiquetas");
  assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("Actividad registrada"));
});

test("FE-S6-06 por defecto muestra solo los últimos eventos y ofrece 'Ver toda la actividad'", () => {
  const eventos = Array.from({ length: 7 }, (_, i) => ({
    id: String(i), tipo_evento: "CAMPO_CORREGIDO", fecha_evento: mas(i * 60), ...usuario, metadata: { fila: i + 2, campo: "sueldo" },
  }));
  const corto = Traza.htmlPanel(eventos, { expandido: false, ahora: new Date(mas(600)).getTime() });
  assert.equal((corto.match(/class="traza-item/g) || []).length, Traza.VISIBLES_POR_DEFECTO);
  assert.match(corto, /Ver toda la actividad \(4 más\)/);
  assert.match(corto, /7 eventos · 7 correcciones/);
  const largo = Traza.htmlPanel(eventos, { expandido: true });
  assert.equal((largo.match(/class="traza-item/g) || []).length, 7);
  assert.match(largo, /Ver menos/);
  assert.match(Traza.htmlPanel([]), /Aún no hay acciones registradas/);
});

// ------------------------------------------------------------------ mensajes seguros

test("FE-S6-07 errores 5xx nunca muestran el texto del servidor", () => {
  const m = Mensajes.mensajeSeguro(500, { mensaje: 'Error: relation "valia.planillas" does not exist' });
  assert.equal(m, Mensajes.GENERICOS[500]);
  assert.equal(Mensajes.mensajeSeguro(503, { mensaje: "ECONNREFUSED 127.0.0.1:5432" }), Mensajes.GENERICOS[503]);
});

test("FE-S6-08 mensajes 4xx con trazas, rutas o SQL se reemplazan por uno genérico", () => {
  const filtrados = [
    "TypeError: Cannot read properties of undefined (reading 'empleados')",
    "at Object.<anonymous> (/app/src/server.ts:312:9)",
    "duplicate key value violates unique constraint \"planillas_pkey\"",
    "SELECT * FROM valia.usuarios WHERE id = 1",
    "No se encontró C:\\VALIA\\storage\\originales\\abc.bin",
    "Error: algo falló",
  ];
  for (const texto of filtrados) {
    assert.equal(Mensajes.pareceSeguro(texto), false, texto);
    assert.equal(Mensajes.mensajeSeguro(400, { mensaje: texto }), Mensajes.GENERICOS[400]);
  }
});

test("FE-S6-09 mensajes 4xx de negocio, claros y sin datos internos, se conservan", () => {
  const m = "No se puede descargar la planilla: se detectó una alteración en el archivo original.";
  assert.equal(Mensajes.mensajeSeguro(409, { codigo: "INTEGRIDAD_ALTERADA", mensaje: m }), m);
  assert.equal(Mensajes.mensajeSeguro(400, { mensaje: "Campo o valor no permitido." }), "Campo o valor no permitido.");
});

test("FE-S6-10 401 y 403 usan siempre un texto propio (no revelan el motivo exacto)", () => {
  assert.equal(Mensajes.mensajeSeguro(401, { mensaje: "Token abc123 expirado en sesiones" }), Mensajes.GENERICOS[401]);
  assert.equal(Mensajes.mensajeSeguro(403, { mensaje: "Rol LECTOR sin permiso" }), Mensajes.GENERICOS[403]);
});

test("FE-S6-11 sin cuerpo JSON o con códigos desconocidos se usa un mensaje genérico", () => {
  assert.equal(Mensajes.mensajeSeguro(404, null), Mensajes.GENERICOS[404]);
  assert.equal(Mensajes.mensajeSeguro(418, null), Mensajes.GENERICOS[400]);
  assert.equal(Mensajes.mensajeSeguro(NaN as any, null), Mensajes.GENERICOS[500]);
  assert.equal(Mensajes.mensajeSeguro(400, { mensaje: "x".repeat(500) }), Mensajes.GENERICOS[400]);
});

test("FE-S6-12 errores de red y timeout se clasifican con mensajes de conexión", () => {
  const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
  assert.equal(Mensajes.desdeExcepcion(abort), Mensajes.GENERICOS.timeout);
  assert.equal(Mensajes.desdeExcepcion(new TypeError("Failed to fetch")), Mensajes.GENERICOS.red);
  const http = Object.assign(new Error("x"), { valiaMensaje: "Planilla no encontrada." });
  assert.equal(Mensajes.desdeExcepcion(http), "Planilla no encontrada.");
});
