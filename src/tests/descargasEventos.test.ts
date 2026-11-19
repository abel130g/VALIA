// PB-12, fase 3: descargas registradas y eventos sin duplicar.
// Prueba el flujo completo por HTTP contra el servidor real (PORT=0 = puerto libre).
// Primer import a propósito: fija STORAGE_DIR en una carpeta temporal antes de
// que se cargue huella.ts, para no escribir originales de prueba en storage/.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before, mock } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'crypto';
import { readFileSync, rmSync, writeFileSync } from 'fs';
import * as path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { pool } from '../db/pool';
// require (no import): mock.method necesita el objeto real de exports del módulo.
// generarExcelSIPE exporta con getters no configurables; se falla XLSX.write, que es lo que usa por dentro.
const XLSX = require('xlsx');

// Sin red ni clave real: el CSV pasa por Gemini para mapear columnas, y en el CI no hay
// GEMINI_API_KEY (la carga respondía 500). Se fija una clave falsa y se simula el modelo:
// cada encabezado se mapea a sí mismo (los CSV del dataset ya usan los nombres estándar).
// Así las pruebas tampoco gastan llamadas reales a Gemini.
process.env.GEMINI_API_KEY = 'clave-falsa-para-pruebas';
const { GoogleGenerativeAI } = require('@google/generative-ai');
const geminiFalso = () => ({
  generateContent: async (partes: string[]) => {
    const encabezados: string[] = JSON.parse(partes[0].match(/\[\s*"[\s\S]*?\]/)![0]);
    const mapeo = Object.fromEntries(encabezados.map((e) => [e, e]));
    return { response: { candidates: [], text: () => JSON.stringify(mapeo) } };
  },
});

// Como en trazabilidad.test.ts: los eventos no se pueden borrar (009), así que
// las pruebas usan el usuario del seed de desarrollo y dejan sus eventos en la bitácora.
const EMAIL = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
const CLAVE = process.env.CLAVE_A || 'Valia123!';
const DATASET = path.join(__dirname, '../../docs/sprint6/dataset-demo');
const UA = 'prueba-automatizada-pb12-descargas';

let servidor: Server;
let base = '';
let cookie = '';
const creadas = new Set<string>();

before(async () => {
  mock.method(GoogleGenerativeAI.prototype, 'getGenerativeModel', geminiFalso);
  // PORT=0: el sistema operativo asigna un puerto libre y no choca con npm run dev.
  process.env.PORT = '0';
  servidor = require('../server').servidor; // require: la prueba fija PORT antes de cargar el servidor
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ email: EMAIL, password: CLAVE }),
  });
  assert.strictEqual(r.status, 200, 'No se pudo iniciar sesión con el usuario del seed');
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

function pedir(ruta: string, init: RequestInit = {}) {
  return fetch(base + ruta, {
    ...init,
    headers: { cookie, 'user-agent': UA, ...(init.headers as object) },
  });
}

/** Sube un CSV del dataset con un nombre único, para no chocar con planillas reales. */
async function subir(archivo: string, nombre: string) {
  const form = new FormData();
  form.append('archivo', new Blob([readFileSync(path.join(DATASET, archivo))], { type: 'text/csv' }), nombre);
  const r = await pedir('/api/planillas', { method: 'POST', body: form });
  let id: string;
  if (r.status === 200) {
    id = r.headers.get('x-planilla-id')!;
    await r.arrayBuffer();
  } else {
    id = (await r.json()).id;
  }
  creadas.add(id);
  return { status: r.status, id };
}

async function eventos(planillaId: string) {
  const r = await pool.query(
    `SELECT tipo_evento, tipo_actor, ip, user_agent, rol_snapshot, metadata
       FROM valia.eventos_planilla WHERE planilla_id = $1 ORDER BY fecha_evento, id`,
    [planillaId]
  );
  return r.rows;
}

const contar = (evs: { tipo_evento: string }[], tipo: string) =>
  evs.filter((e) => e.tipo_evento === tipo).length;

function exigirDatosDelActor(evs: any[]) {
  for (const e of evs.filter((x) => x.tipo_actor === 'USUARIO')) {
    assert.ok(e.ip, `${e.tipo_evento} sin ip`);
    assert.ok(e.user_agent, `${e.tipo_evento} sin user_agent`);
    assert.ok(e.rol_snapshot, `${e.tipo_evento} sin rol_snapshot`);
  }
}

test('carga sin problemas: un solo evento de carga y un ARCHIVO_DESCARGADO de carga inicial', async () => {
  const { status, id } = await subir('planilla_noviembre.csv', `pb12-${randomUUID()}.csv`);
  assert.strictEqual(status, 200);

  const evs = await eventos(id);
  assert.strictEqual(contar(evs, 'PLANILLA_CARGADA'), 1);
  assert.strictEqual(contar(evs, 'PLANILLA_REEMPLAZADA'), 0);
  const desc = evs.filter((e) => e.tipo_evento === 'ARCHIVO_DESCARGADO');
  assert.strictEqual(desc.length, 1);
  assert.deepStrictEqual(desc[0].metadata, { origen: 'carga_inicial' });
  assert.strictEqual(desc[0].user_agent, UA);
  exigirDatosDelActor(evs);
});

test('cada descarga repetida añade un ARCHIVO_DESCARGADO nuevo', async () => {
  const { id } = await subir('planilla_noviembre.csv', `pb12-${randomUUID()}.csv`);
  for (let i = 0; i < 2; i++) {
    const r = await pedir(`/api/planillas/${id}/descargar`);
    assert.strictEqual(r.status, 200);
    await r.arrayBuffer();
  }
  const evs = await eventos(id);
  assert.strictEqual(contar(evs, 'ARCHIVO_DESCARGADO'), 3); // carga inicial + 2
  assert.strictEqual(evs.filter((e) => e.metadata?.origen === 'descarga').length, 2);
  assert.strictEqual(contar(evs, 'PLANILLA_CARGADA'), 1);
  exigirDatosDelActor(evs);
});

test('si falla generar el Excel no hay evento ni cambio de estado', async () => {
  const { id } = await subir('planilla_noviembre.csv', `pb12-${randomUUID()}.csv`);
  // Se deja en CORREGIDA para ver si la descarga la pasaría a COMPLETADA.
  await pool.query(
    `UPDATE valia.planillas
        SET estado_id = (SELECT id FROM valia.estados_planilla WHERE codigo = 'CORREGIDA')
      WHERE id = $1`,
    [id]
  );
  const estado = async () =>
    (await pool.query(
      `SELECT e.codigo FROM valia.planillas p JOIN valia.estados_planilla e ON e.id = p.estado_id WHERE p.id = $1`,
      [id]
    )).rows[0].codigo;
  const antes = (await eventos(id)).length;

  const falso = mock.method(XLSX, 'write', () => {
    throw new Error('fallo forzado');
  });
  const silencio = mock.method(console, 'error', () => {});
  try {
    const r = await pedir(`/api/planillas/${id}/descargar`);
    assert.strictEqual(r.status, 500);
    await r.arrayBuffer();
  } finally {
    falso.mock.restore();
    silencio.mock.restore();
  }
  assert.strictEqual((await eventos(id)).length, antes, 'no debe haber eventos nuevos');
  assert.strictEqual(await estado(), 'CORREGIDA');

  // Sin el fallo, la misma descarga sí registra el evento y completa la planilla.
  const ok = await pedir(`/api/planillas/${id}/descargar`);
  assert.strictEqual(ok.status, 200);
  await ok.arrayBuffer();
  assert.strictEqual(await estado(), 'COMPLETADA');
  assert.strictEqual((await eventos(id)).length, antes + 2); // ARCHIVO_DESCARGADO + CAMBIO_ESTADO
});

test('una carga que reemplaza deja un solo evento de carga: PLANILLA_REEMPLAZADA', async () => {
  const nombre = `pb12-${randomUUID()}.csv`;
  const primera = await subir('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(primera.status, 422);
  const segunda = await subir('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(segunda.status, 422);
  assert.notStrictEqual(segunda.id, primera.id);

  const vieja = await eventos(primera.id);
  assert.strictEqual(contar(vieja, 'PLANILLA_CARGADA'), 1);
  assert.strictEqual(contar(vieja, 'PLANILLA_ELIMINADA'), 1);

  const nueva = await eventos(segunda.id);
  assert.strictEqual(contar(nueva, 'PLANILLA_REEMPLAZADA'), 1);
  assert.strictEqual(contar(nueva, 'PLANILLA_CARGADA'), 0);
  exigirDatosDelActor([...vieja, ...nueva]);
});

test('editar, marcar corregida y borrar dejan ip, user_agent y rol_snapshot', async () => {
  const { id } = await subir('planilla_octubre_demo.csv', `pb12-${randomUUID()}.csv`);

  const edit = await pedir(`/api/planillas/${id}/empleados/0`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ campo: 'sueldo', valor: 1000 }),
  });
  assert.strictEqual(edit.status, 200);
  await edit.arrayBuffer();

  // Con problemas pendientes responde 400; igual deja su CAMBIO_ESTADO de usuario.
  const marca = await pedir(`/api/planillas/${id}/marcar-corregida`, { method: 'POST' });
  await marca.arrayBuffer();

  const borra = await pedir(`/api/planillas/${id}`, { method: 'DELETE' });
  assert.strictEqual(borra.status, 200);
  await borra.arrayBuffer();

  const evs = await eventos(id);
  assert.strictEqual(contar(evs, 'CAMPO_CORREGIDO'), 1);
  assert.strictEqual(contar(evs, 'PLANILLA_ELIMINADA'), 1);
  assert.ok(evs.filter((e) => e.tipo_actor === 'USUARIO').length >= 4);
  exigirDatosDelActor(evs);
});

// Petición de Frontend: la carga informa si reemplazó una planilla anterior.
// 422 → campo `reemplazoDe`; 200 → cabecera `X-Planilla-Reemplazada` (expuesta a CORS).
async function subirCrudo(archivo: string, nombre: string) {
  const form = new FormData();
  form.append('archivo', new Blob([readFileSync(path.join(DATASET, archivo))], { type: 'text/csv' }), nombre);
  const r = await pedir('/api/planillas', { method: 'POST', body: form });
  const cuerpo = r.status === 200 ? (await r.arrayBuffer(), null) : await r.json();
  const id = r.status === 200 ? r.headers.get('x-planilla-id')! : cuerpo.id;
  creadas.add(id);
  return { status: r.status, id, cuerpo, reemplazada: r.headers.get('x-planilla-reemplazada'), expuestas: r.headers.get('access-control-expose-headers') ?? '' };
}

test('carga con problemas: reemplazoDe es null la primera vez y el id anterior al reemplazar', async () => {
  const nombre = `pb12-${randomUUID()}.csv`;
  const primera = await subirCrudo('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(primera.status, 422);
  assert.strictEqual(primera.cuerpo.reemplazoDe, null);

  const segunda = await subirCrudo('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(segunda.status, 422);
  assert.strictEqual(segunda.cuerpo.reemplazoDe, primera.id);
});

test('carga sin problemas: X-Planilla-Reemplazada solo aparece si reemplazó, y se expone', async () => {
  const sola = await subirCrudo('planilla_noviembre.csv', `pb12-${randomUUID()}.csv`);
  assert.strictEqual(sola.status, 200);
  assert.strictEqual(sola.reemplazada, null);
  assert.match(sola.expuestas, /X-Planilla-Reemplazada/);

  // Una pendiente (422) reemplazada por una versión corregida (200) con el mismo nombre.
  const nombre = `pb12-${randomUUID()}.csv`;
  const pendiente = await subirCrudo('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(pendiente.status, 422);
  const corregida = await subirCrudo('planilla_noviembre.csv', nombre);
  assert.strictEqual(corregida.status, 200);
  assert.strictEqual(corregida.reemplazada, pendiente.id);
});

test('si la anterior está ALTERADA se conserva y la carga no informa reemplazo', async () => {
  const nombre = `pb12-${randomUUID()}.csv`;
  const vieja = await subirCrudo('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(vieja.status, 422);
  writeFileSync(path.join(STORAGE, 'originales', vieja.id), 'contenido manipulado');

  const nueva = await subirCrudo('planilla_octubre_demo.csv', nombre);
  assert.strictEqual(nueva.status, 422);
  assert.strictEqual(nueva.cuerpo.reemplazoDe, null);
  const sigue = await pool.query('SELECT 1 FROM valia.planillas WHERE id = $1', [vieja.id]);
  assert.strictEqual(sigue.rowCount, 1, 'La alterada se conserva como evidencia');
});
