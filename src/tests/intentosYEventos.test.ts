// PB-13 (Sprint 8, fase 3): intentos de acceso persistentes y eventos sospechosos.
// Prueba por HTTP contra el servidor real (PORT=0). Crea sus organizaciones y usuarios y
// los borra; limpia los contadores de intentos_login que crea. Los eventos de
// eventos_sospechosos no se pueden borrar (migración 010) y se aíslan con un User-Agent propio.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'crypto';
import { rmSync } from 'fs';
import * as bcrypt from 'bcryptjs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { pool } from '../db/pool';
import {
  MAX_INTENTOS,
  claveIntentos,
  consultarBloqueo,
  limpiarIntentos,
  registrarEventoSospechoso,
  registrarIntentoFallido,
} from '../repositories/seguridadRepository';

const sufijo = randomUUID().slice(0, 8);
const UA = `prueba-pb13-${sufijo}`;
const CLAVE = 'ClaveDePrueba-13!';
const correo = (n: string) => `${n}-${sufijo}@pb13.test`;

let servidor: Server;
let base = '';
const orgs = { X: '', Y: '' };
const ids: Record<string, string> = {};
const claves = new Set<string>();   // claves de intentos_login a limpiar
let planillaAjena = '';

async function crearOrg(nombre: string) {
  return (await pool.query(
    `INSERT INTO valia.organizaciones (tipo, razon_social) VALUES ('EMPRESA', $1) RETURNING id`,
    [`${nombre} ${sufijo}`]
  )).rows[0].id as string;
}

async function crearUsuario(alias: string, org: string, rol: string) {
  const hash = await bcrypt.hash(CLAVE, 10);
  ids[alias] = (await pool.query(
    `INSERT INTO valia.usuarios (nombres, apellidos, email, password_hash)
     VALUES ($1, 'PB13', $2, $3) RETURNING id`, [alias, correo(alias), hash]
  )).rows[0].id;
  const uo = (await pool.query(
    `INSERT INTO valia.usuario_organizacion (usuario_id, organizacion_id) VALUES ($1, $2) RETURNING id`,
    [ids[alias], org]
  )).rows[0].id;
  await pool.query(
    `INSERT INTO valia.usuario_organizacion_rol (usuario_organizacion_id, rol_id)
     SELECT $1, id FROM valia.roles WHERE codigo = $2`, [uo, rol]
  );
  return uo as string;
}

async function post(ruta: string, cuerpo: unknown, cookie?: string) {
  const r = await fetch(base + ruta, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], datos: (await r.json().catch(() => null)) as any };
}

async function get(ruta: string, cookie?: string) {
  const r = await fetch(base + ruta, { headers: { 'user-agent': UA, ...(cookie ? { cookie } : {}) } });
  return { status: r.status, datos: (await r.json().catch(() => null)) as any };
}

const login = (email: string, password: string) => post('/api/auth/login', { email, password });

/** Clave que usa el servidor para esta prueba: se descubre con un intento y se guarda para limpiar. */
async function claveDe(email: string): Promise<string> {
  // La IP de loopback la decide el servidor: se prueban sus formas posibles.
  for (const ipTxt of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    const c = claveIntentos(ipTxt, email);
    const r = await pool.query('SELECT 1 FROM valia.intentos_login WHERE clave = $1', [c]);
    if ((r.rowCount ?? 0) > 0) { claves.add(c); return c; }
  }
  throw new Error('No se encontró la clave de intentos de la prueba');
}

async function eventos(tipo: string, extra = '') {
  return (await pool.query(
    `SELECT * FROM valia.eventos_sospechosos WHERE tipo = $1 AND user_agent = $2 ${extra} ORDER BY fecha`,
    [tipo, UA]
  )).rows;
}

before(async () => {
  process.env.PORT = '0';
  servidor = require('../server').servidor;
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  orgs.X = await crearOrg('Org X');
  orgs.Y = await crearOrg('Org Y');
  await crearUsuario('adminx', orgs.X, 'ADMIN_EMPRESA');
  const uoY = await crearUsuario('adminy', orgs.Y, 'ADMIN_EMPRESA');
  await crearUsuario('bloqueado', orgs.X, 'ELABORADOR_EMPRESA');
  await crearUsuario('limpia', orgs.X, 'ELABORADOR_EMPRESA');
  await crearUsuario('ventana', orgs.X, 'ELABORADOR_EMPRESA');

  const estado = (await pool.query('SELECT id FROM valia.estados_planilla ORDER BY id LIMIT 1')).rows[0].id;
  planillaAjena = (await pool.query(
    `INSERT INTO valia.planillas (organizacion_id, cargada_por_usuario_organizacion_id, estado_id,
                                  nombre_archivo_original, formato)
     VALUES ($1, $2, $3, $4, 'CSV') RETURNING id`,
    [orgs.Y, uoY, estado, `pb13-${sufijo}.csv`]
  )).rows[0].id;
});

after(async () => {
  await pool.query('DELETE FROM valia.planillas WHERE id = $1', [planillaAjena]);
  const lista = Object.values(ids);
  await pool.query('DELETE FROM valia.usuario_organizacion WHERE usuario_id = ANY($1)', [lista]);
  await pool.query('DELETE FROM valia.usuarios WHERE id = ANY($1)', [lista]);
  await pool.query('DELETE FROM valia.organizaciones WHERE id = ANY($1)', [[orgs.X, orgs.Y]]);
  await pool.query('DELETE FROM valia.intentos_login WHERE clave = ANY($1)', [[...claves]]);
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  await pool.end();
  rmSync(STORAGE, { recursive: true, force: true });
});

test('cinco fallos bloquean (429), incluso con la contraseña correcta, y dejan un evento', async () => {
  const email = correo('bloqueado');
  for (let i = 0; i < MAX_INTENTOS; i++) {
    assert.strictEqual((await login(email, 'incorrecta-xyz')).status, 401, `intento ${i + 1}`);
  }
  const clave = await claveDe(email);
  assert.strictEqual(await consultarBloqueo(clave), true);
  assert.strictEqual((await login(email, 'incorrecta-xyz')).status, 429);
  assert.strictEqual((await login(email, CLAVE)).status, 429, 'bloqueado aunque la clave sea correcta');

  const ev = await eventos('BLOQUEO_LOGIN');
  assert.strictEqual(ev.length, 1, 'un solo evento por bloqueo');
  assert.strictEqual(ev[0].metadata.intentos, MAX_INTENTOS);
  assert.ok(!JSON.stringify(ev[0].metadata).includes(CLAVE));
  assert.ok(!JSON.stringify(ev[0].metadata).includes(email), 'el correo no va en claro');
});

test('el bloqueo sobrevive a "reiniciar" el módulo: el estado vive en la base, no en memoria', async () => {
  const email = correo('bloqueado');
  const clave = await claveDe(email);
  for (const ruta of ['../service/authService', '../repositories/seguridadRepository']) {
    delete require.cache[require.resolve(ruta)];
  }
  const nuevo = require('../service/authService');
  assert.strictEqual(await nuevo.estaBloqueado(clave), true);
  assert.strictEqual((await login(email, CLAVE)).status, 429);
});

test('correo inexistente y existente responden igual (sin enumeración de usuarios)', async () => {
  const fantasma = correo('no-existe');
  const real = correo('ventana');
  for (let i = 0; i < MAX_INTENTOS; i++) {
    const a = await login(fantasma, 'incorrecta-xyz');
    const b = await login(real, 'incorrecta-xyz');
    assert.strictEqual(a.status, b.status);
    assert.deepStrictEqual(a.datos, b.datos);
  }
  const a = await login(fantasma, 'incorrecta-xyz');
  const b = await login(real, 'incorrecta-xyz');
  assert.strictEqual(a.status, 429);
  assert.strictEqual(b.status, 429);
  assert.deepStrictEqual(a.datos, b.datos);
  claves.add(await claveDe(fantasma));
  claves.add(await claveDe(real));
});

test('una ventana vencida reinicia el contador y levanta el bloqueo', async () => {
  const clave = await claveDe(correo('ventana'));
  assert.strictEqual(await consultarBloqueo(clave), true);
  await pool.query(
    `UPDATE valia.intentos_login SET inicio_ventana = NOW() - INTERVAL '20 minutes',
            bloqueado_hasta = NOW() - INTERVAL '5 minutes' WHERE clave = $1`, [clave]);
  assert.strictEqual(await consultarBloqueo(clave), false);
  const estado = await registrarIntentoFallido(clave);
  assert.strictEqual(estado.contador, 1);
  assert.strictEqual(estado.bloqueado, false);
  assert.strictEqual((await login(correo('ventana'), CLAVE)).status, 200, 'ya puede entrar');
});

test('un acceso correcto limpia el contador', async () => {
  const email = correo('limpia');
  for (let i = 0; i < MAX_INTENTOS - 1; i++) await login(email, 'incorrecta-xyz');
  const clave = await claveDe(email);
  const antes = (await pool.query('SELECT contador FROM valia.intentos_login WHERE clave = $1', [clave])).rows[0];
  assert.strictEqual(antes.contador, MAX_INTENTOS - 1);

  assert.strictEqual((await login(email, CLAVE)).status, 200);
  const despues = await pool.query('SELECT 1 FROM valia.intentos_login WHERE clave = $1', [clave]);
  assert.strictEqual(despues.rowCount, 0, 'el contador se borra tras un login correcto');

  // Con el contador limpio, otros 4 fallos no bloquean.
  for (let i = 0; i < MAX_INTENTOS - 1; i++) assert.strictEqual((await login(email, 'incorrecta-xyz')).status, 401);
  await limpiarIntentos(clave);
});

test('intentos simultáneos no se pierden (contador atómico)', async () => {
  const clave = claveIntentos('203.0.113.9', correo('concurrente'));
  claves.add(clave);
  const r = await Promise.all(Array.from({ length: 12 }, () => registrarIntentoFallido(clave)));
  assert.strictEqual(Math.max(...r.map((x) => x.contador)), 12);
  assert.strictEqual(new Set(r.map((x) => x.contador)).size, 12, 'cada intento recibe un número distinto');
});

test('token revocado o desconocido: evento sospechoso sin guardar el token', async () => {
  const sesion = await login(correo('adminx'), CLAVE);
  assert.strictEqual(sesion.status, 200);
  const cookie = sesion.cookie;
  assert.strictEqual((await get('/api/auth/me', cookie)).status, 200);
  await post('/api/auth/logout', {}, cookie);
  assert.strictEqual((await get('/api/auth/me', cookie)).status, 401);

  const revocados = await eventos('SESION_REVOCADA_REUTILIZADA');
  assert.strictEqual(revocados.length, 1);
  assert.strictEqual(revocados[0].usuario_id, ids.adminx);
  const token = cookie.split('=')[1];
  assert.ok(!JSON.stringify(revocados[0]).includes(token), 'el token no se guarda');

  assert.strictEqual((await get('/api/auth/me', 'valia_sid=' + 'a'.repeat(64))).status, 401);
  assert.strictEqual((await eventos('TOKEN_INVALIDO')).length, 1);

  // Sin cookie es una petición anónima normal: no deja evento.
  assert.strictEqual((await get('/api/auth/me')).status, 401);
  assert.strictEqual((await eventos('TOKEN_INVALIDO')).length, 1);
});

test('acceso a organización ajena: misma respuesta y evento ORGANIZACION_AJENA', async () => {
  const { cookie } = await login(correo('adminx'), CLAVE);

  const cambio = await post('/api/auth/organizacion-activa', { organizacionId: orgs.Y }, cookie);
  assert.strictEqual(cambio.status, 403);

  // adminx no tiene rol de planillas: la ruta de planillas se prueba con un elaborador de X.
  const { cookie: cookieElab } = await login(correo('limpia'), CLAVE);
  assert.strictEqual((await get(`/api/planillas/${planillaAjena}`, cookieElab)).status, 404);
  assert.strictEqual((await get(`/api/planillas/${randomUUID()}`, cookieElab)).status, 404);

  const usuario = await fetch(`${base}/api/usuarios/${ids.adminy}/desactivar`, {
    method: 'POST', headers: { 'user-agent': UA, cookie },
  });
  assert.strictEqual(usuario.status, 404);

  const ev = await eventos('ORGANIZACION_AJENA');
  const origenes = ev.map((e: any) => e.metadata.origen).sort();
  assert.deepStrictEqual(origenes, ['organizacion-activa', 'planilla', 'usuarios'],
    'una planilla inexistente no genera evento; la de otra organización sí');
  assert.ok(ev.every((e: any) => e.organizacion_id === orgs.X));
  const p = ev.find((e: any) => e.metadata.origen === 'planilla');
  assert.strictEqual(p.metadata.planillaId, planillaAjena);
});

test('valia_app no puede modificar ni borrar eventos sospechosos', async () => {
  const antes = await eventos('BLOQUEO_LOGIN');
  const f = antes[0];
  await assert.rejects(pool.query(`UPDATE valia.eventos_sospechosos SET tipo = 'X' WHERE id = $1`, [f.id]), /permission denied|permiso denegado/i);
  await assert.rejects(pool.query('DELETE FROM valia.eventos_sospechosos WHERE id = $1', [f.id]), /permission denied|permiso denegado/i);
  assert.strictEqual((await eventos('BLOQUEO_LOGIN')).length, antes.length);
});

test('un fallo al registrar el evento no lanza error', async () => {
  const ok = await registrarEventoSospechoso({ tipo: 'PRUEBA_FALLO', usuarioId: 'esto-no-es-uuid' });
  assert.strictEqual(ok, false);
});
