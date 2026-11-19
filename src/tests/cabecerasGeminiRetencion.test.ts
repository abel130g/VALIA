// PB-13, fase 4: cabeceras de seguridad, enmascarado para Gemini, limpieza segura de
// originales huérfanos y límite de eventos TOKEN_INVALIDO por IP.
// Primer import a propósito: fija STORAGE_DIR en una carpeta temporal.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before, mock } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'crypto';
import { existsSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'fs';
import * as path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { pool } from '../db/pool';
import { enmascararIdentificadores, enmascararLista } from '../service/enmascarado';
import { limpiarOriginalesHuerfanos } from '../service/mantenimiento';
import {
  MAX_TOKEN_INVALIDO,
  VENTANA_TOKEN_INVALIDO_MS,
  permitirEventoTokenInvalido,
  reiniciarLimiteTokenInvalido,
} from '../service/authService';

process.env.GEMINI_API_KEY = 'clave-falsa-para-pruebas';
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { mapearColumnasConGemini } = require('../service/geminiMapper');

/** Lo que "recibió" Gemini en cada llamada simulada. */
const enviadoAGemini: string[] = [];
const geminiFalso = () => ({
  generateContent: async (partes: string[]) => {
    enviadoAGemini.push(partes[0]);
    const encabezados: string[] = JSON.parse(partes[0].match(/\[\n[\s\S]*?\n\]/)![0]);
    // Con identificadores enmascarados, el "modelo" elige el marcador como columna del documento.
    const mapeo = encabezados.includes('[ID]')
      ? { numeroDocumento: '[ID]', sueldo: 'SALARIO' }
      : Object.fromEntries(encabezados.map((e) => [e, e]));
    return { response: { candidates: [], text: () => JSON.stringify(mapeo) } };
  },
});

const EMAIL = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
const CLAVE = process.env.CLAVE_A || 'Valia123!';
const DATASET = path.join(__dirname, '../../docs/sprint6/dataset-demo');
const UA = 'prueba-automatizada-pb13-fase4-' + randomUUID();

let servidor: Server;
let base = '';
let cookie = '';
const creadas = new Set<string>();

before(async () => {
  mock.method(GoogleGenerativeAI.prototype, 'getGenerativeModel', geminiFalso);
  process.env.PORT = '0';
  servidor = require('../server').servidor;
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ email: EMAIL, password: CLAVE }),
  });
  assert.strictEqual(r.status, 200);
  cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
});

after(async () => {
  mock.restoreAll();
  await pool.query('DELETE FROM valia.planillas WHERE id = ANY($1)', [[...creadas]]);
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  await pool.end();
  rmSync(STORAGE, { recursive: true, force: true });
});

// ---------------------------------------------------------------- cabeceras

test('cabeceras de seguridad en páginas, API, estáticos y errores', async () => {
  for (const ruta of ['/login.html', '/api/auth/me', '/app.js', '/no-existe-' + randomUUID()]) {
    const r = await fetch(base + ruta);
    await r.arrayBuffer();
    const h = r.headers;
    assert.ok(h.get('content-security-policy'), `${ruta}: falta CSP`);
    assert.strictEqual(h.get('x-content-type-options'), 'nosniff', ruta);
    assert.strictEqual(h.get('referrer-policy'), 'no-referrer', ruta);
    assert.strictEqual(h.get('x-frame-options'), 'DENY', ruta);
    assert.match(h.get('permissions-policy') ?? '', /camera=\(\)/, ruta);
    assert.strictEqual(h.get('x-powered-by'), null, ruta);
    // Sobre http de desarrollo no hay HSTS.
    assert.strictEqual(h.get('strict-transport-security'), null, ruta);
  }
});

test('la CSP no admite eval ni inline y bloquea frames, objetos y orígenes ajenos', async () => {
  const csp = (await fetch(base + '/login.html')).headers.get('content-security-policy')!;
  for (const prohibido of ["'unsafe-eval'", "'unsafe-inline'", 'http:', 'https:', '*']) {
    assert.ok(!csp.split(/[;\s]+/).includes(prohibido), `CSP contiene ${prohibido}: ${csp}`);
  }
  for (const exigido of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'"]) {
    assert.ok(csp.includes(exigido), `CSP sin ${exigido}`);
  }
});

test('HSTS solo en producción', () => {
  const { cabecerasSeguridad } = require('../service/cabecerasSeguridad');
  const previo = process.env.NODE_ENV;
  try {
    for (const [env, esperado] of [['production', true], ['development', false]] as const) {
      process.env.NODE_ENV = env;
      const puestas: Record<string, string> = {};
      cabecerasSeguridad({ secure: false }, { setHeader: (k: string, v: string) => { puestas[k] = v; } }, () => {});
      assert.strictEqual('Strict-Transport-Security' in puestas, esperado, env);
    }
  } finally {
    if (previo === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previo;
  }
});

test('el frontend no usa lo que la CSP prohíbe (sin <script>/<style> inline, onclick= ni recursos externos)', () => {
  const dir = path.join(__dirname, '../../public');
  const htmls = readdirSync(dir).filter((f) => f.endsWith('.html'));
  assert.ok(htmls.length > 0);
  for (const f of htmls) {
    const html = readFileSync(path.join(dir, f), 'utf8');
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      assert.match(m[1], /\bsrc=/, `${f}: <script> inline`);
    }
    assert.ok(!/<style\b/i.test(html), `${f}: <style> inline`);
    assert.ok(!/\sstyle\s*=/i.test(html), `${f}: atributo style=`);
    assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html), `${f}: manejador on…=`);
    assert.ok(!/(?:src|href)\s*=\s*["']https?:\/\//i.test(html), `${f}: recurso externo`);
  }
});

// -------------------------------------------------------------- enmascarado

test('enmascara cédulas y números largos y deja intactos los encabezados normales', () => {
  assert.strictEqual(enmascararIdentificadores('8-123-456'), '[ID]');
  assert.strictEqual(enmascararIdentificadores('PE-12-345'), '[ID]');
  assert.strictEqual(enmascararIdentificadores('8-NT-1-1234'), '[ID]');
  assert.strictEqual(enmascararIdentificadores('1234567890'), '[NUM]');
  for (const normal of ['SALARIO', 'CÉDULA', 'SEGURO SOCIAL', 'CUOTA S.S. 9.75%', 'MES 10-2026']) {
    assert.strictEqual(enmascararIdentificadores(normal), normal);
  }
});

test('enmascararLista numera repetidos y restaura el texto original', () => {
  const l = enmascararLista(['8-123-456', '9-111-222', 'SALARIO']);
  assert.strictEqual(new Set(l.enviados).size, 3);
  assert.ok(l.enviados.every((e) => !/\d{3}/.test(e)));
  assert.strictEqual(l.restaurar(l.enviados[0]), '8-123-456');
  assert.strictEqual(l.restaurar(l.enviados[1]), '9-111-222');
  assert.strictEqual(l.restaurar('SALARIO'), 'SALARIO');
  assert.strictEqual(l.modificados, 2);
});

test('Gemini no recibe identificadores en claro y el mapeo vuelve con los encabezados reales', async () => {
  enviadoAGemini.length = 0;
  const encabezados = ['CEDULA', '8-123-456', 'SEGURO SOCIAL', '1234567890', 'SALARIO'];
  const mapeo = await mapearColumnasConGemini(encabezados);
  const enviado = enviadoAGemini.join('\n');
  assert.ok(!enviado.includes('8-123-456'), 'la cédula viajó en claro');
  assert.ok(!enviado.includes('1234567890'), 'el número largo viajó en claro');
  assert.ok(enviado.includes('SALARIO'));
  assert.strictEqual(mapeo.numeroDocumento, '8-123-456', 'el marcador se restaura al encabezado original');
  assert.strictEqual(mapeo.sueldo, 'SALARIO');
});

// ------------------------------------------------------------------ retención

const originales = () => path.join(STORAGE, 'originales');
const viejo = (ruta: string, dias: number) => {
  const t = new Date(Date.now() - dias * 24 * 3600 * 1000);
  utimesSync(ruta, t, t);
};

test('limpieza de huérfanos: respeta la evidencia, lo reciente y lo que no es UUID; dry-run por defecto', async () => {
  // Una planilla real (completada) con su original en disco.
  const form = new FormData();
  form.append('archivo', new Blob([readFileSync(path.join(DATASET, 'planilla_noviembre.csv'))], { type: 'text/csv' }), `pb13-${randomUUID()}.csv`);
  const r = await fetch(base + '/api/planillas', { method: 'POST', body: form, headers: { cookie, 'user-agent': UA } });
  assert.strictEqual(r.status, 200);
  await r.arrayBuffer();
  const idEvidencia = r.headers.get('x-planilla-id')!;
  creadas.add(idEvidencia);
  const evidencia = path.join(originales(), idEvidencia);
  assert.ok(existsSync(evidencia));
  viejo(evidencia, 400); // muy vieja, pero tiene planilla: NO se toca

  const huerfanoViejo = path.join(originales(), randomUUID());
  const huerfanoReciente = path.join(originales(), randomUUID());
  const ajeno = path.join(originales(), 'notas.txt');
  writeFileSync(huerfanoViejo, 'x'); viejo(huerfanoViejo, 30);
  writeFileSync(huerfanoReciente, 'x');
  writeFileSync(ajeno, 'x'); viejo(ajeno, 30);

  const nombre = (p: string) => path.basename(p);
  const seco = await limpiarOriginalesHuerfanos({ dias: 7 }); // dry-run por defecto
  assert.strictEqual(seco.dryRun, true);
  assert.deepStrictEqual(seco.candidatos, [nombre(huerfanoViejo)]);
  assert.deepStrictEqual(seco.borrados, []);
  assert.ok(existsSync(huerfanoViejo), 'dry-run no borra');

  const real = await limpiarOriginalesHuerfanos({ dias: 7, dryRun: false });
  assert.deepStrictEqual(real.borrados, [nombre(huerfanoViejo)]);
  assert.ok(!existsSync(huerfanoViejo));
  assert.ok(existsSync(evidencia), 'el original de una planilla nunca se borra');
  assert.ok(existsSync(huerfanoReciente), 'lo reciente se respeta');
  assert.ok(existsSync(ajeno), 'lo que no es UUID se ignora');

  const otra = await limpiarOriginalesHuerfanos({ dias: 7, dryRun: false }); // idempotente
  assert.deepStrictEqual(otra.borrados, []);
  const fila = await pool.query('SELECT 1 FROM valia.planillas WHERE id = $1', [idEvidencia]);
  assert.strictEqual(fila.rowCount, 1);
});

// ------------------------------------------------------- límite por IP

test('permitirEventoTokenInvalido: máximo N por IP y ventana, y se reabre al vencer', () => {
  reiniciarLimiteTokenInvalido();
  const t0 = 1_000_000;
  for (let i = 0; i < MAX_TOKEN_INVALIDO; i++) assert.strictEqual(permitirEventoTokenInvalido('1.1.1.1', t0 + i), true);
  assert.strictEqual(permitirEventoTokenInvalido('1.1.1.1', t0 + 10), false);
  assert.strictEqual(permitirEventoTokenInvalido('2.2.2.2', t0 + 10), true, 'otra IP no se ve afectada');
  assert.strictEqual(permitirEventoTokenInvalido('1.1.1.1', t0 + VENTANA_TOKEN_INVALIDO_MS + 1), true);
  reiniciarLimiteTokenInvalido();
});

test('tokens al azar desde una IP: todos dan 401 pero solo se registran MAX_TOKEN_INVALIDO eventos', async () => {
  reiniciarLimiteTokenInvalido();
  const ua = 'prueba-pb13-azar-' + randomUUID();
  for (let i = 0; i < MAX_TOKEN_INVALIDO + 4; i++) {
    const r = await fetch(base + '/api/auth/me', {
      headers: { cookie: 'valia_sid=' + randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''), 'user-agent': ua },
    });
    assert.strictEqual(r.status, 401);
    await r.arrayBuffer();
  }
  const n = await pool.query(`SELECT count(*)::int AS n FROM valia.eventos_sospechosos WHERE tipo = 'TOKEN_INVALIDO' AND user_agent = $1`, [ua]);
  assert.strictEqual(n.rows[0].n, MAX_TOKEN_INVALIDO);
  reiniciarLimiteTokenInvalido();
});
