// PB-17 (Sprint 8, fase 2): gestión de usuarios y organización activa.
// Prueba por HTTP contra el servidor real (PORT=0 = puerto libre). Crea sus propias
// organizaciones y usuarios y los borra al final; los eventos de eventos_sospechosos
// no se pueden borrar (migración 010) y quedan como en las pruebas de planillas.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'crypto';
import { rmSync } from 'fs';
import * as bcrypt from 'bcryptjs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { pool } from '../db/pool';

const UA = 'prueba-automatizada-pb17-usuarios';
const CLAVE = 'ClaveDePrueba-17!';
const sufijo = randomUUID().slice(0, 8);
const correo = (n: string) => `${n}-${sufijo}@pb17.test`;

let servidor: Server;
let base = '';
const orgs = { X: '', Y: '' };
const ids: Record<string, string> = {};   // usuarioId por alias
const cookies: Record<string, string> = {};

async function crearOrg(nombre: string): Promise<string> {
  const r = await pool.query(
    `INSERT INTO valia.organizaciones (tipo, razon_social) VALUES ('EMPRESA', $1) RETURNING id`,
    [`${nombre} ${sufijo}`]
  );
  return r.rows[0].id;
}

/** Usuario directo en la base (con el mismo hash que el login) y membresía con roles. */
async function crearUsuarioBase(alias: string, organizacionId: string, rol: string): Promise<string> {
  const hash = await bcrypt.hash(CLAVE, 10);
  let r = await pool.query(
    `INSERT INTO valia.usuarios (nombres, apellidos, email, password_hash)
     VALUES ($1, 'PB17', $2, $3) RETURNING id`,
    [alias, correo(alias), hash]
  );
  ids[alias] = r.rows[0].id;
  await unirAOrg(alias, organizacionId, rol);
  return ids[alias];
}

async function unirAOrg(alias: string, organizacionId: string, rol: string) {
  const uo = await pool.query(
    `INSERT INTO valia.usuario_organizacion (usuario_id, organizacion_id)
     VALUES ($1, $2) RETURNING id`,
    [ids[alias], organizacionId]
  );
  await pool.query(
    `INSERT INTO valia.usuario_organizacion_rol (usuario_organizacion_id, rol_id)
     SELECT $1, id FROM valia.roles WHERE codigo = $2`,
    [uo.rows[0].id, rol]
  );
}

async function login(alias: string, email = correo(alias)): Promise<string> {
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ email, password: CLAVE }),
  });
  assert.strictEqual(r.status, 200, `No se pudo iniciar sesión con ${alias}`);
  cookies[alias] = (r.headers.get('set-cookie') ?? '').split(';')[0];
  return cookies[alias];
}

async function api(metodo: string, ruta: string, alias?: string, cuerpo?: unknown) {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: {
      'user-agent': UA,
      ...(alias ? { cookie: cookies[alias] } : {}),
      ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, datos: (await r.json().catch(() => null)) as any };
}

const nuevo = (n: string, extra: object = {}) => ({
  nombres: n, apellidos: 'Prueba', email: correo(n), password: CLAVE, roles: ['ELABORADOR_EMPRESA'], ...extra,
});

before(async () => {
  process.env.PORT = '0';
  servidor = require('../server').servidor;
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  orgs.X = await crearOrg('Org X');
  orgs.Y = await crearOrg('Org Y');
  await crearUsuarioBase('adminx', orgs.X, 'ADMIN_EMPRESA');      // único administrador de X
  await crearUsuarioBase('elabx', orgs.X, 'ELABORADOR_EMPRESA');
  await crearUsuarioBase('audx', orgs.X, 'AUDITOR_CSS');          // rol de la CSS dentro de X
  await crearUsuarioBase('adminy', orgs.Y, 'ADMIN_EMPRESA');
  await crearUsuarioBase('multi', orgs.X, 'ELABORADOR_EMPRESA');  // pertenece a X y a Y
  await unirAOrg('multi', orgs.Y, 'ELABORADOR_EMPRESA');
  for (const a of ['adminx', 'elabx', 'adminy']) await login(a);
});

after(async () => {
  const lista = Object.values(ids);
  await pool.query('DELETE FROM valia.usuario_organizacion WHERE usuario_id = ANY($1)', [lista]);
  await pool.query('DELETE FROM valia.usuarios WHERE id = ANY($1)', [lista]);       // sesiones en cascada
  await pool.query('DELETE FROM valia.organizaciones WHERE id = ANY($1)', [[orgs.X, orgs.Y]]);
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  await pool.end();
  rmSync(STORAGE, { recursive: true, force: true });
});

test('solo el administrador de la organización entra a /api/usuarios', async () => {
  assert.strictEqual((await api('GET', '/api/usuarios')).status, 401);
  assert.strictEqual((await api('GET', '/api/usuarios', 'elabx')).status, 403);
  const r = await api('GET', '/api/usuarios', 'adminx');
  assert.strictEqual(r.status, 200);
  const emails = r.datos.usuarios.map((u: any) => u.email);
  assert.ok(emails.includes(correo('elabx')));
  assert.ok(!emails.includes(correo('adminy')), 'No debe listar usuarios de otra organización');
  assert.deepStrictEqual(r.datos.rolesAsignables.sort(), ['ADMIN_EMPRESA', 'ELABORADOR_EMPRESA']);
});

test('crear: usa la organización de la sesión, no la del cuerpo, y no devuelve la contraseña', async () => {
  const r = await api('POST', '/api/usuarios', 'adminx', nuevo('creado', { organizacionId: orgs.Y }));
  assert.strictEqual(r.status, 201);
  ids.creado = r.datos.usuarioId;
  assert.ok(!JSON.stringify(r.datos).includes(CLAVE));
  const m = await pool.query('SELECT organizacion_id FROM valia.usuario_organizacion WHERE usuario_id = $1', [ids.creado]);
  assert.deepStrictEqual(m.rows.map((f) => f.organizacion_id), [orgs.X]);
  await login('creado');                                   // el hash sirve para el login
  assert.strictEqual((await api('POST', '/api/usuarios', 'adminx', nuevo('creado'))).status, 409, 'correo repetido');
  assert.strictEqual((await api('POST', '/api/usuarios', 'adminx', nuevo('corta', { password: 'corta' }))).status, 400);
  assert.strictEqual((await api('POST', '/api/usuarios', 'adminx', nuevo('rolmalo', { roles: ['NO_EXISTE'] }))).status, 400);
});

test('sin escalada: no se asignan roles de la CSS ni se gestiona a quien los tiene', async () => {
  for (const rol of ['AUDITOR_CSS', 'OPERADOR_CSS', 'ADMIN_SEGURIDAD_CSS']) {
    const c = await api('POST', '/api/usuarios', 'adminx', nuevo('escalada', { roles: [rol] }));
    assert.strictEqual(c.status, 403, `crear con ${rol}`);
    const p = await api('PUT', `/api/usuarios/${ids.elabx}/roles`, 'adminx', { roles: [rol] });
    assert.strictEqual(p.status, 403, `asignar ${rol}`);
  }
  const roles = await api('GET', '/api/usuarios', 'adminx');
  assert.deepStrictEqual(roles.datos.usuarios.find((u: any) => u.usuarioId === ids.elabx).roles, ['ELABORADOR_EMPRESA']);
  assert.strictEqual((await api('PUT', `/api/usuarios/${ids.audx}/roles`, 'adminx', { roles: ['ELABORADOR_EMPRESA'] })).status, 403);
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.audx}/desactivar`, 'adminx')).status, 403);
  const ev = await pool.query(
    `SELECT 1 FROM valia.eventos_sospechosos WHERE tipo = 'ESCALADA_DENEGADA' AND usuario_id = $1 AND organizacion_id = $2`,
    [ids.adminx, orgs.X]
  );
  assert.ok((ev.rowCount ?? 0) >= 1, 'El intento de escalada queda en la bitácora de seguridad');
});

test('usuario de otra organización: 404 al gestionarlo y no se toca', async () => {
  assert.strictEqual((await api('PUT', `/api/usuarios/${ids.adminy}/roles`, 'adminx', { roles: ['ELABORADOR_EMPRESA'] })).status, 404);
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.adminy}/desactivar`, 'adminx')).status, 404);
  assert.strictEqual((await api('POST', '/api/usuarios/no-es-uuid/desactivar', 'adminx')).status, 404);
  const u = await pool.query(
    'SELECT estado FROM valia.usuario_organizacion WHERE usuario_id = $1 AND organizacion_id = $2', [ids.adminy, orgs.Y]);
  assert.strictEqual(u.rows[0].estado, 'ACTIVA');
});

test('asignar roles registra el cambio y el último administrador no se puede quitar (409)', async () => {
  const ok = await api('PUT', `/api/usuarios/${ids.elabx}/roles`, 'adminx', { roles: ['ELABORADOR_EMPRESA', 'ADMIN_EMPRESA'] });
  assert.strictEqual(ok.status, 200);
  const ev = await pool.query(
    `SELECT metadata FROM valia.eventos_sospechosos
      WHERE tipo = 'ROLES_CAMBIADOS' AND metadata->>'objetivoUsuarioId' = $1`, [ids.elabx]);
  assert.strictEqual(ev.rowCount, 1);
  // Ahora hay dos administradores: elabx vuelve a ser elaborador sin problema.
  assert.strictEqual((await api('PUT', `/api/usuarios/${ids.elabx}/roles`, 'adminx', { roles: ['ELABORADOR_EMPRESA'] })).status, 200);
  // adminx es otra vez el único: ni quitarse el rol ni desactivarse.
  assert.strictEqual((await api('PUT', `/api/usuarios/${ids.adminx}/roles`, 'adminx', { roles: ['ELABORADOR_EMPRESA'] })).status, 409);
  const d = await api('POST', `/api/usuarios/${ids.adminx}/desactivar`, 'adminx');
  assert.strictEqual(d.status, 409);
  assert.strictEqual(d.datos.codigo, 'ULTIMO_ADMINISTRADOR');
  assert.strictEqual((await api('GET', '/api/usuarios', 'adminx')).status, 200, 'su sesión sigue viva');
});

test('con dos administradores se puede desactivar a uno, pero no al que queda', async () => {
  await api('PUT', `/api/usuarios/${ids.elabx}/roles`, 'adminx', { roles: ['ADMIN_EMPRESA'] });
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.elabx}/desactivar`, 'adminx')).status, 200);
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.adminx}/desactivar`, 'adminx')).status, 409);
});

test('desactivar conserva al usuario, revoca sus sesiones y su cookie deja de funcionar (401)', async () => {
  const vivo = await api('GET', '/api/auth/me', 'creado');
  assert.strictEqual(vivo.status, 200);
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.creado}/desactivar`, 'adminx')).status, 200);
  assert.strictEqual((await api('GET', '/api/auth/me', 'creado')).status, 401);
  const s = await pool.query('SELECT fecha_revocacion FROM valia.sesiones WHERE usuario_id = $1', [ids.creado]);
  assert.ok(s.rows.length > 0 && s.rows.every((f) => f.fecha_revocacion !== null));
  const u = await pool.query('SELECT 1 FROM valia.usuarios WHERE id = $1', [ids.creado]);
  assert.strictEqual(u.rowCount, 1, 'No se borra');
  const lista = await api('GET', '/api/usuarios', 'adminx');
  assert.strictEqual(lista.datos.usuarios.find((x: any) => x.usuarioId === ids.creado).estado, 'INACTIVA');
  const intento = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ email: correo('creado'), password: CLAVE }),
  });
  assert.strictEqual(intento.status, 401, 'tampoco puede volver a entrar');
  assert.strictEqual((await api('POST', `/api/usuarios/${ids.creado}/activar`, 'adminx')).status, 200);
  await login('creado');
  assert.strictEqual((await api('GET', '/api/auth/me', 'creado')).status, 200);
});

test('organización activa: el selector solo acepta organizaciones propias y viaja en la sesión', async () => {
  await login('multi');
  const antes = await api('GET', '/api/auth/me', 'multi');
  assert.strictEqual(antes.status, 200);
  assert.strictEqual(antes.datos.organizacionActiva.id, orgs.X);
  assert.deepStrictEqual(antes.datos.organizacionesDisponibles.map((o: any) => o.id).sort(), [orgs.X, orgs.Y].sort());

  const cambio = await api('POST', '/api/auth/organizacion-activa', 'multi', { organizacionId: orgs.Y });
  assert.strictEqual(cambio.status, 200);
  assert.strictEqual(cambio.datos.organizacionActiva.id, orgs.Y);
  assert.strictEqual((await api('GET', '/api/auth/me', 'multi')).datos.organizacionActiva.id, orgs.Y);
  const col = await pool.query('SELECT organizacion_activa_id FROM valia.sesiones WHERE usuario_id = $1', [ids.multi]);
  assert.strictEqual(col.rows[0].organizacion_activa_id, orgs.Y);

  // Una organización ajena (adminx no pertenece a Y) o inventada no cambia nada.
  assert.strictEqual((await api('POST', '/api/auth/organizacion-activa', 'adminx', { organizacionId: orgs.Y })).status, 403);
  assert.strictEqual((await api('POST', '/api/auth/organizacion-activa', 'adminx', { organizacionId: randomUUID() })).status, 403);
  assert.strictEqual((await api('POST', '/api/auth/organizacion-activa', 'adminx', { organizacionId: 'x' })).status, 400);
  assert.strictEqual((await api('POST', '/api/auth/organizacion-activa')).status, 401);
  assert.strictEqual((await api('GET', '/api/auth/me', 'adminx')).datos.organizacionActiva.id, orgs.X);
});

test('organización activa: si la membresía se desactiva, la sesión vuelve a una organización válida', async () => {
  await pool.query(`UPDATE valia.usuario_organizacion SET estado = 'INACTIVA' WHERE usuario_id = $1 AND organizacion_id = $2`, [ids.multi, orgs.Y]);
  const r = await api('GET', '/api/auth/me', 'multi');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.datos.organizacionActiva.id, orgs.X);
  assert.deepStrictEqual(r.datos.organizacionesDisponibles.map((o: any) => o.id), [orgs.X]);
});
