/**
 * Pruebas nuevas Sprint 7 · Frontend
 *  - FE-S7-01..05: eventos nuevos de la bitácora en la vista de actividad (PB-12)
 *  - FE-S7-06..07: la interfaz no expone datos sensibles ni depende de terceros
 *  - FE-S7-08..13: adaptación al backend real (rutas del auditor, forma de los
 *    eventos, integridad "sin verificar", exportación CSV, eliminar con 409)
 *
 * No requieren PostgreSQL: prueban la lógica pura de presentación y los archivos estáticos.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const Traza = require("../../public/trazabilidad.js");
const Integridad = require("../../public/integridad.js");
const Exportar = require("../../public/exportar.js");

const PUBLIC = path.resolve(__dirname, "../../public");
const base = "2026-11-16T15:00:00.000Z";
const mas = (seg: number) => new Date(new Date(base).getTime() + seg * 1000).toISOString();
const usuario = { usuario_nombres: "Elbis", usuario_apellidos: "Vallejos", tipo_actor: "USUARIO" };

// ------------------------------------------------------------------ eventos nuevos (PB-12)

test("FE-S7-01 el borrado de una planilla se muestra como evento propio, con tono de borrado", () => {
  const [ev] = Traza.preparar([{ id: "1", tipo_evento: "PLANILLA_ELIMINADA", fecha_evento: base, ...usuario }]);
  assert.equal(ev.titulo, "Planilla eliminada");
  assert.equal(ev.tono, "borrado");
  // El backend registra el borrado y conserva los eventos (migración 009): el texto lo dice.
  assert.match(ev.detalle, /^Se eliminó la planilla\..*actividad anterior se conserva en la bitácora/);
  assert.equal(ev.actor, "Elbis Vallejos");

  const [reemplazo] = Traza.preparar([{ id: "2", tipo_evento: "PLANILLA_ELIMINADA", fecha_evento: base, ...usuario,
    metadata: { motivo: "reemplazo", nombreArchivo: "a.csv" } }]);
  assert.match(reemplazo.detalle, /al cargar una nueva versión/);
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

// ------------------------------------------------------------------ backend real (PB-11, PB-12, PB-19, HU-11)

const leer = (archivo: string) => fs.readFileSync(path.join(PUBLIC, archivo), "utf8");

test("FE-S7-08 un solo intérprete para los eventos de empresa y de auditor (snake_case)", () => {
  // Fila cruda tal como la devuelve GET /api/auditoria/eventos (auditoriaRepository.SELECT_EVENTOS).
  const auditor = Traza.normalizar({
    id: "e1", planilla_id: "84025270-5e19-4d3c-ac64-10a1a205c8b6", planilla_existe: false,
    organizacion_id: "7f17", organizacion: "Tecnología Istmeña, S.A.", tipo_evento: "PLANILLA_ELIMINADA",
    descripcion: "La planilla fue eliminada por el usuario.", fecha_evento: base, tipo_actor: "USUARIO",
    rol_snapshot: "ELABORADOR_EMPRESA,ADMIN_EMPRESA", ip: "10.0.0.8", user_agent: "Mozilla/5.0",
    estado_anterior: null, estado_nuevo: null,
    metadata: { motivo: "eliminacion", nombreArchivo: "planilla_noviembre.csv", huella: "76fa8ea7" },
    usuario_nombres: "Carlos", usuario_apellidos: "Martínez",
  });
  assert.equal(auditor.planillaExiste, false);
  assert.equal(auditor.planillaId, "84025270-5e19-4d3c-ac64-10a1a205c8b6");
  assert.equal(auditor.organizacion, "Tecnología Istmeña, S.A.");
  assert.equal(auditor.archivo, "planilla_noviembre.csv");
  assert.equal(auditor.rol, "Elaborador de planillas, Administrador de empresa");
  assert.equal(auditor.actor, "Carlos Martínez");

  // Forma de GET /api/planillas/:id/eventos (eventoRepository.listarEventos): sin datos de auditoría.
  const empresa = Traza.normalizar({ id: "e2", tipo_evento: "ARCHIVO_DESCARGADO", descripcion: "x", fecha_evento: base,
    tipo_actor: "USUARIO", metadata: { origen: "descarga" }, usuario_nombres: "Carlos", usuario_apellidos: "Martínez" });
  assert.equal(empresa.planillaExiste, null);
  assert.equal(empresa.planillaId, "");
  assert.equal(empresa.rol, "");
  assert.match(empresa.detalle, /queda en solo lectura/);

  // Nunca se pintan IP, user agent ni prefijos de huella.
  const html = Traza.htmlPanel([{ ...auditor, tipo_evento: "PLANILLA_ELIMINADA", fecha_evento: base,
    ip: "10.0.0.8", user_agent: "Mozilla/5.0", metadata: { huella: "76fa8ea7" } }]);
  assert.ok(!/10\.0\.0\.8|Mozilla|76fa8ea7/.test(html));
});

test("FE-S7-09 integridad: 'sin verificar' solo para quien lo pide y como clave de filtro", () => {
  assert.equal(Integridad.clave(null), "sin_verificar");
  assert.equal(Integridad.clave({ estado: "VERIFICADA" }), "verificada");
  assert.equal(Integridad.clave({ estado: "ALTERADA" }), "alterada");
  assert.equal(Integridad.etiqueta(null), "Sin verificar");
  assert.equal(Integridad.etiqueta({ estado: "ALTERADA" }), "Alterada");
  assert.equal(Integridad.htmlCompacto(null), "", "la empresa no ve un indicador inventado");
  assert.match(Integridad.htmlCompacto(null, { sinVerificar: true }), /integridad-chip neutro[\s\S]*Sin verificar/);
  assert.ok(!/Integridad verificada/.test(Integridad.htmlCompacto(null, { sinVerificar: true })));
});

test("FE-S7-10 CSV: BOM UTF-8, comillas escapadas, CRLF y fórmulas neutralizadas", () => {
  const columnas = [
    { titulo: "Organización", valor: (f: any) => f.org },
    { titulo: "Empleados", valor: (f: any) => f.n },
  ];
  const texto = Exportar.csv(columnas, [
    { org: 'Empresa "La Única", S.A.', n: 6 },
    { org: "=HYPERLINK(\"http://x\")", n: 0 },
    { org: "+1", n: null },
    { org: "-2", n: undefined },
    { org: "@SUM(A1)", n: 1 },
    { org: "\tTab", n: 2 },
  ]);
  assert.ok(texto.startsWith("﻿"), "lleva BOM");
  const lineas = texto.slice(1).split("\r\n");
  assert.equal(lineas[0], '"Organización","Empleados"');
  assert.equal(lineas[1], '"Empresa ""La Única"", S.A.","6"');
  assert.equal(lineas[2], '"\'=HYPERLINK(""http://x"")","0"');
  assert.equal(lineas[3], '"\'+1",""');
  assert.equal(lineas[4], '"\'-2",""');
  assert.equal(lineas[5], '"\'@SUM(A1)","1"');
  assert.equal(lineas[6], '"\'\tTab","2"');
  assert.equal(lineas[7], "", "termina en CRLF");
  assert.equal(Exportar.fechaHora("no-es-fecha"), "");
});

test("FE-S7-11 cada rol usa sus rutas: auditor /api/auditoria/*, empresa /api/planillas*", () => {
  const dashboard = leer("dashboard.js");
  assert.match(dashboard, /\/api\/auditoria\/planillas/);
  assert.match(dashboard, /\/api\/auditoria\/organizaciones/);
  assert.match(dashboard, /ValiaAuth\.listo/, "espera el rol antes de pedir el historial");
  const revision = leer("revision.js");
  assert.match(revision, /\/api\/auditoria\/planillas\//);
  assert.match(revision, /ValiaAuth\.listo/);
  const bitacora = leer("bitacora.js");
  assert.match(bitacora, /\/api\/auditoria\/eventos/);
  assert.match(bitacora, /esAuditor\(usuario\)/, "la empresa no consulta la bitácora");
  assert.match(leer("auth.js"), /listo/);
});

test("FE-S7-12 el historial del auditor exporta CSV generado en el navegador", () => {
  const html = leer("dashboard.html");
  assert.match(html, /<script src="exportar\.js" defer><\/script>/);
  assert.match(html, /id="exportar-csv"[^>]*data-solo-auditor/);
  assert.match(html, /value="sin_verificar"/);
  const exportar = leer("exportar.js");
  assert.match(exportar, /new Blob\(/);
  assert.ok(!/innerHTML/.test(exportar));
  assert.match(leer("dashboard.js"), /COLUMNAS_CSV[\s\S]*Organización[\s\S]*RUC[\s\S]*Período[\s\S]*Archivo[\s\S]*Fecha de carga[\s\S]*Estado[\s\S]*Integridad[\s\S]*Empleados[\s\S]*Errores[\s\S]*Anomalías/);
});

test("FE-S7-13 eliminar respeta los 409 del backend y los textos no prometen lo que no existe", () => {
  const dashboard = leer("dashboard.js");
  assert.match(dashboard, /p\.estado !== 'completada' && !alterada/, "no se ofrece eliminar completadas ni alteradas");
  assert.match(dashboard, /err\.status === 409/);
  assert.match(dashboard, /El borrado queda registrado en la bitácora/);
  assert.match(leer("bitacora.html"), /Los eventos se conservan aunque la planilla se elimine/);
  // La franja del auditor no afirma que sus consultas se registran (el backend lo dejó para S9).
  const franja = /franja\.innerHTML = `([^`]*)`/.exec(leer("auth.js"));
  assert.ok(franja && !/registr/i.test(franja[1]));
});
