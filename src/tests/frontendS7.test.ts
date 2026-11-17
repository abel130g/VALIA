/**
 * Pruebas nuevas Sprint 7 · Frontend
 *  - FE-S7-01..05: eventos nuevos de la bitácora en la vista de actividad (PB-12)
 *  - FE-S7-06..07: la interfaz no expone datos sensibles ni depende de terceros
 *
 * No requieren PostgreSQL: prueban la lógica pura de presentación y los archivos estáticos.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const Traza = require("../../public/trazabilidad.js");
const Integridad = require("../../public/integridad.js");

const PUBLIC = path.resolve(__dirname, "../../public");
const base = "2026-11-16T15:00:00.000Z";
const mas = (seg: number) => new Date(new Date(base).getTime() + seg * 1000).toISOString();
const usuario = { usuario_nombres: "Elbis", usuario_apellidos: "Vallejos", tipo_actor: "USUARIO" };

// ------------------------------------------------------------------ eventos nuevos (PB-12)

test("FE-S7-01 el borrado de una planilla se muestra como evento propio, con tono de borrado", () => {
  const [ev] = Traza.preparar([{ id: "1", tipo_evento: "PLANILLA_ELIMINADA", fecha_evento: base, ...usuario }]);
  assert.equal(ev.titulo, "Planilla eliminada");
  assert.equal(ev.tono, "borrado");
  assert.match(ev.detalle, /Se eliminó la planilla/);
  assert.equal(ev.actor, "Elbis Vallejos");
});

test("FE-S7-02 la descarga de la carga inicial se distingue de la descarga posterior", () => {
  const lista = Traza.preparar([
    { id: "1", tipo_evento: "ARCHIVO_DESCARGADO", fecha_evento: base, ...usuario, metadata: { cargaInicial: true } },
    { id: "2", tipo_evento: "ARCHIVO_DESCARGADO", fecha_evento: mas(3600), ...usuario },
    { id: "3", tipo_evento: "ARCHIVO_DESCARGADO", fecha_evento: mas(7200), ...usuario, metadata: JSON.stringify({ origen: "carga_inicial" }) },
  ]);
  assert.equal(lista.length, 3);
  assert.match(lista[2].detalle, /en la misma carga/);          // id 1
  assert.match(lista[1].detalle, /queda en solo lectura/);      // id 2
  assert.match(lista[0].detalle, /en la misma carga/);          // id 3 (metadata como texto)
  assert.ok(lista.every((e: any) => e.titulo === "Excel SIPE descargado"));
});

test("FE-S7-03 la descarga del archivo original cuenta como descarga en el resumen", () => {
  const lista = Traza.preparar([
    { id: "1", tipo_evento: "ARCHIVO_ORIGINAL_DESCARGADO", fecha_evento: base, ...usuario },
    { id: "2", tipo_evento: "ARCHIVO_DESCARGADO", fecha_evento: mas(600), ...usuario },
  ]);
  assert.equal(lista[1].titulo, "Archivo original descargado");
  assert.equal(Traza.resumenConteos(lista), "2 descargas");
});

test("FE-S7-04 los eventos nuevos se pintan con las mismas clases que verifica el Sprint 6", () => {
  const html = Traza.htmlPanel([
    { id: "1", tipo_evento: "PLANILLA_CARGADA", fecha_evento: base, ...usuario },
    { id: "2", tipo_evento: "PLANILLA_ELIMINADA", fecha_evento: mas(900), ...usuario },
  ], { expandido: true, ahora: new Date(mas(1000)).getTime() });
  assert.equal((html.match(/class="traza-item/g) || []).length, 2);
  assert.match(html, /traza-item tono-borrado/);
  assert.match(html, /Última acción: <strong>Planilla eliminada<\/strong>/);
});

test("FE-S7-05 un tipo de evento que el frontend no conoce no rompe la vista", () => {
  const [ev] = Traza.preparar([{ id: "1", tipo_evento: "TASA_PATRONAL_ACTUALIZADA", fecha_evento: base, tipo_actor: "SISTEMA" }]);
  assert.equal(ev.titulo, "Actividad registrada");
  assert.equal(ev.tono, "info");
  assert.ok(Traza.icono("tono-que-no-existe").startsWith("<svg"));
});

// ------------------------------------------------------------------ seguridad de la interfaz

test("FE-S7-06 la línea de tiempo y el indicador de integridad nunca muestran la huella SHA-256", () => {
  const huella = "a".repeat(64);
  const html = Traza.htmlPanel([{ id: "1", tipo_evento: "INTEGRIDAD_VERIFICADA", fecha_evento: base, tipo_actor: "SISTEMA",
    metadata: { huella, huellaSha256: huella } }]);
  assert.ok(!html.includes(huella), "la huella no debe aparecer en la actividad");
  const tarjeta = Integridad.htmlTarjeta({ estado: "VERIFICADA", verificadaEn: base, huella });
  const chip = Integridad.htmlCompacto({ estado: "ALTERADA", huella });
  assert.ok(!tarjeta.includes(huella) && !chip.includes(huella), "la huella solo la pinta la vista del auditor");
});

test("FE-S7-07 las páginas no cargan recursos de terceros ni llevan scripts o estilos en línea", () => {
  const paginas = fs.readdirSync(PUBLIC).filter(f => f.endsWith(".html"));
  assert.ok(paginas.length >= 6);
  for (const pagina of paginas) {
    const html = fs.readFileSync(path.join(PUBLIC, pagina), "utf8");
    assert.ok(!/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(html), `${pagina}: recurso externo`);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${pagina}: script en línea`);
    assert.ok(!/<style[\s>]/i.test(html), `${pagina}: bloque <style>`);
    assert.ok(!/\sstyle\s*=/i.test(html), `${pagina}: atributo style`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${pagina}: manejador de evento en línea`);
  }
  const css = fs.readdirSync(path.join(PUBLIC, "css"), { recursive: true }) as string[];
  for (const archivo of css.filter(f => String(f).endsWith(".css"))) {
    const texto = fs.readFileSync(path.join(PUBLIC, "css", String(archivo)), "utf8");
    assert.ok(!/@import/i.test(texto), `${archivo}: @import`);
    assert.ok(!/url\(\s*["']?(?:https?:)?\/\//i.test(texto), `${archivo}: url externa`);
  }
});
