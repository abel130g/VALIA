// PB-11, fase 4 del Sprint 07: consultas de solo lectura del auditor de la CSS.
// Prueba por HTTP contra el servidor real (PORT=0 = puerto libre).
// Primer import a propósito: fija STORAGE_DIR en una carpeta temporal antes de
// que se cargue huella.ts, para no escribir originales de prueba en storage/.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before } from 'node:test';
import assert from 'node:assert';
import { createHash, randomUUID } from 'crypto';
import { mkdirSync, rmSync, writeFileSync } from 'fs';
import * as path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { pool } from '../db/pool';

// Usuarios de los seeds: 003_seed_dev.sql, seed-segunda-organizacion.sql y seed-auditor.sql.
// Las contraseñas de prueba están en esos archivos.
const EMAIL_A = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
const CLAVE_A = process.env.CLAVE_A || 'Valia123!';
const EMAIL_B = process.env.USUARIO_B || 'ana@otraempresa.com';
const EMAIL_AUDITOR = process.env.USUARIO_AUDITOR || 'auditor@css-pruebas.test';
const CLAVE_AUDITOR = process.env.CLAVE_AUDITOR || 'Valia123!';
const UA = 'prueba-automatizada-pb11-auditor';

let servidor: Server;
let base = '';
const cookies: Record<'empresa' | 'auditor', string> = { empresa: '', auditor: '' };

// Fixtures: A y C en la organización de Carlos, B en la de Ana. C se borra en una prueba.
const fx = {
  orgA: '', orgB: '', uoA: '', uoB: '',
  planA: randomUUID(), planB: randomUUID(), planC: randomUUID(),
};
const creadas = [fx.planA, fx.planB, fx.planC];
const DOC_TRABAJADOR = '8-123-4567';

async function login(email: string, clave: string): Promise<string> {
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ email, password: clave }),
  });
  assert.strictEqual(r.status, 200, `No se pudo iniciar sesión con ${email} (¿falta el seed?)`);
  return (r.headers.get('set-cookie') ?? '').split(';')[0];
}

function pedir(ruta: string, cookie?: string, init: RequestInit = {}) {
  return fetch(base + ruta, {
    ...init,
    headers: { 'user-agent': UA, ...(cookie ? { cookie } : {}), ...(init.headers as object) },
  });
}

async function json(ruta: string, cookie?: string) {
  const r = await pedir(ruta, cookie);
  return { status: r.status, datos: await r.json().catch(() => null) as any };
}

async function membresia(email: string) {
  const r = await pool.query(
    `SELECT uo.id, uo.organizacion_id
       FROM valia.usuario_organizacion uo
       JOIN valia.usuarios u ON u.id = uo.usuario_id
      WHERE LOWER(u.email) = LOWER($1) AND uo.estado = 'ACTIVA'
      ORDER BY uo.fecha_inicio LIMIT 1`,
    [email]
  );
  assert.ok(r.rows[0], `Falta la membresía de ${email}`);
  return r.rows[0];
}

/** Planilla sintética con original en el almacén temporal, un registro y errores con valor. */
async function crearPlanilla(id: string, organizacionId: string, uoId: string) {
  const original = Buffer.from(`fixture sintético PB-11 ${id}\n`);
  mkdirSync(path.join(STORAGE, 'originales'), { recursive: true });
  writeFileSync(path.join(STORAGE, 'originales', id), original);
  const emp = { tipoDocumento: 'Cédula', numeroDocumento: DOC_TRABAJADOR, nombre: 'JUAN', apellido: 'PEREZ', sueldo: 1000 };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO valia.planillas
         (id, organizacion_id, cargada_por_usuario_organizacion_id, estado_id, nombre_archivo_original,
          formato, hash_original, ruta_archivo, estado_integridad, fecha_verificacion)
       VALUES ($1, $2, $3, (SELECT id FROM valia.estados_planilla WHERE codigo = 'PENDIENTE'),
               $4, 'csv', $5, $6, 'VERIFICADA', NOW() - interval '1 day')`,
      [id, organizacionId, uoId, `pb11-auditor-${id}.csv`,
       createHash('sha256').update(original).digest('hex'), `originales/${id}`]
    );
    await client.query(
      `INSERT INTO valia.registros_planilla (planilla_id, numero_fila, numero_documento, nombre_completo, datos_normalizados)
       VALUES ($1, 2, $2, 'JUAN PEREZ', $3)`,
      [id, DOC_TRABAJADOR, JSON.stringify(emp)]
    );
    await client.query(
      `INSERT INTO valia.datos_patronales_reportados (planilla_id, periodo_reportado, datos_adicionales)
       VALUES ($1, '2026-10', $2)`,
      [id, JSON.stringify({
        periodo: '2026-10', totalAnomalias: 1,
        errores: [{ fila: 2, campo: 'numeroDocumento', mensaje: 'Documento inválido.', valor: DOC_TRABAJADOR }],
      })]
    );
    await client.query(
      `INSERT INTO valia.eventos_planilla
         (planilla_id, organizacion_id, usuario_organizacion_id, tipo_actor, tipo_evento, descripcion, metadata)
       VALUES ($1, $2, $3, 'USUARIO', 'CAMPO_CORREGIDO', 'Fixture PB-11.', $4)`,
      [id, organizacionId, uoId, JSON.stringify({ fila: 2, campo: 'nombre', nuevoValor: 'JUAN' })]
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

before(async () => {
  process.env.PORT = '0';
  servidor = require('../server').servidor; // require: la prueba fija PORT antes de cargar el servidor
  if (!servidor.listening) await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  const a = await membresia(EMAIL_A);
  const b = await membresia(EMAIL_B);
  assert.notStrictEqual(a.organizacion_id, b.organizacion_id, 'Los usuarios A y B deben ser de organizaciones distintas');
  Object.assign(fx, { orgA: a.organizacion_id, uoA: a.id, orgB: b.organizacion_id, uoB: b.id });

  await crearPlanilla(fx.planA, fx.orgA, fx.uoA);
  await crearPlanilla(fx.planB, fx.orgB, fx.uoB);
  await crearPlanilla(fx.planC, fx.orgA, fx.uoA);

  cookies.empresa = await login(EMAIL_A, CLAVE_A);
  cookies.auditor = await login(EMAIL_AUDITOR, CLAVE_AUDITOR);
});

after(async () => {
  // Los eventos no se pueden borrar (009): quedan en la bitácora, como en las otras pruebas.
  await pool.query('DELETE FROM valia.planillas WHERE id = ANY($1)', [creadas]);
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  await pool.end();
  rmSync(STORAGE, { recursive: true, force: true });
});

const RUTAS_AUDITORIA = () => [
  '/api/auditoria/planillas',
  `/api/auditoria/planillas/${fx.planA}`,
  `/api/auditoria/planillas/${fx.planA}/eventos`,
  '/api/auditoria/eventos',
  '/api/auditoria/organizaciones',
];

test('el auditor lista planillas de al menos dos organizaciones, sin datos de trabajadores', async () => {
  const { status, datos } = await json('/api/auditoria/planillas', cookies.auditor);
  assert.strictEqual(status, 200);
  const a = datos.planillas.find((p: any) => p.id === fx.planA);
  const b = datos.planillas.find((p: any) => p.id === fx.planB);
  assert.ok(a && b, 'El listado debe incluir las planillas de las dos organizaciones');
  assert.strictEqual(a.organizacionId, fx.orgA);
  assert.strictEqual(b.organizacionId, fx.orgB);
  assert.strictEqual(a.totalEmpleados, 1);
  assert.strictEqual(a.totalErrores, 1);
  assert.strictEqual(a.totalAnomalias, 1);
  assert.strictEqual(a.estado, 'pendiente');
  assert.strictEqual(a.integridad.estado, 'VERIFICADA');
  assert.ok(!('empleados' in a) && !('errores' in a), 'El listado solo lleva totales');
  assert.ok(!JSON.stringify(datos).includes(DOC_TRABAJADOR), 'El listado no debe exponer documentos de trabajadores');
});

test('el listado del auditor no reverifica la integridad (solo lectura)', async () => {
  const antes = await pool.query('SELECT fecha_verificacion FROM valia.planillas WHERE id = $1', [fx.planA]);
  const r = await pedir('/api/auditoria/planillas', cookies.auditor);
  assert.strictEqual(r.status, 200);
  await r.arrayBuffer();
  const despues = await pool.query('SELECT fecha_verificacion FROM valia.planillas WHERE id = $1', [fx.planA]);
  assert.deepStrictEqual(despues.rows[0].fecha_verificacion, antes.rows[0].fecha_verificacion);
});

test('el listado filtra por organización, estado, integridad y fechas', async () => {
  const ids = async (query: string) => {
    const { status, datos } = await json(`/api/auditoria/planillas?${query}`, cookies.auditor);
    assert.strictEqual(status, 200, query);
    return datos.planillas as any[];
  };
  const soloB = await ids(`organizacionId=${fx.orgB}`);
  assert.ok(soloB.some((p) => p.id === fx.planB));
  assert.ok(soloB.every((p) => p.organizacionId === fx.orgB));

  assert.ok((await ids('estado=pendiente')).some((p) => p.id === fx.planA));
  assert.ok(!(await ids('estado=completada')).some((p) => p.id === fx.planA));
  assert.ok((await ids('integridad=VERIFICADA')).some((p) => p.id === fx.planA));
  assert.ok(!(await ids('integridad=ALTERADA')).some((p) => p.id === fx.planA));

  const hoy = new Date().toISOString().slice(0, 10);
  assert.ok((await ids(`desde=2000-01-01&hasta=${hoy}`)).some((p) => p.id === fx.planA));
  assert.ok(!(await ids('desde=2000-01-01&hasta=2000-01-02')).some((p) => p.id === fx.planA));
});

test('filtros inválidos responden 400', async () => {
  for (const query of [
    'estado=borrada',
    'integridad=quizas',
    'organizacionId=no-es-uuid',
    'desde=2026-02-31',
    'desde=2026-11-20&hasta=2026-11-01',
    'estado=pendiente&estado=completada',
  ]) {
    const { status } = await json(`/api/auditoria/planillas?${query}`, cookies.auditor);
    assert.strictEqual(status, 400, query);
  }
  assert.strictEqual((await json('/api/auditoria/eventos?limite=0', cookies.auditor)).status, 400);
  assert.strictEqual((await json('/api/auditoria/eventos?limite=5000', cookies.auditor)).status, 400);
  assert.strictEqual((await json('/api/auditoria/eventos?tipoEvento=x-y', cookies.auditor)).status, 400);
  // Tipos con dígitos (PRUEBA_SEGURIDAD_S6 ya existe en la bitácora) son válidos.
  assert.strictEqual((await json('/api/auditoria/eventos?tipoEvento=PRUEBA_SEGURIDAD_S6', cookies.auditor)).status, 200);
});

test('el detalle trae los errores de procesamiento sin valores ni empleados', async () => {
  const { status, datos } = await json(`/api/auditoria/planillas/${fx.planB}`, cookies.auditor);
  assert.strictEqual(status, 200);
  const p = datos.planilla;
  assert.strictEqual(p.organizacionId, fx.orgB);
  assert.deepStrictEqual(p.errores, [{ fila: 2, campo: 'numeroDocumento', mensaje: 'Documento inválido.' }]);
  assert.strictEqual(p.integridad.estado, 'VERIFICADA');
  assert.ok(!('empleados' in p));
  assert.ok(!JSON.stringify(datos).includes(DOC_TRABAJADOR));
});

test('id que no es UUID o planilla inexistente: 404 (validación repetida en el router)', async () => {
  assert.strictEqual((await json('/api/auditoria/planillas/no-es-uuid', cookies.auditor)).status, 404);
  assert.strictEqual((await json('/api/auditoria/planillas/no-es-uuid/eventos', cookies.auditor)).status, 404);
  assert.strictEqual((await json(`/api/auditoria/planillas/${randomUUID()}`, cookies.auditor)).status, 404);
  assert.strictEqual((await json(`/api/auditoria/planillas/${randomUUID()}/eventos`, cookies.auditor)).status, 404);
});

test('el auditor ve los eventos de una planilla borrada', async () => {
  const borrar = await pedir(`/api/planillas/${fx.planC}`, cookies.empresa, { method: 'DELETE' });
  assert.strictEqual(borrar.status, 200, 'La empresa debe poder borrar su planilla pendiente');
  await borrar.arrayBuffer();

  const { status, datos } = await json(`/api/auditoria/planillas/${fx.planC}/eventos`, cookies.auditor);
  assert.strictEqual(status, 200);
  assert.strictEqual(datos.planillaExiste, false);
  const tipos = datos.eventos.map((e: any) => e.tipo_evento);
  assert.ok(tipos.includes('PLANILLA_ELIMINADA'), 'Falta el evento de borrado');
  assert.ok(tipos.includes('CAMPO_CORREGIDO'), 'Faltan los eventos anteriores al borrado');

  // De CAMPO_CORREGIDO se ve el campo, no el valor del trabajador.
  const corregido = datos.eventos.find((e: any) => e.tipo_evento === 'CAMPO_CORREGIDO');
  assert.strictEqual(corregido.metadata.campo, 'nombre');
  assert.ok(!('nuevoValor' in corregido.metadata));

  // También en la bitácora transversal, filtrada por la organización.
  const t = await json(`/api/auditoria/eventos?organizacionId=${fx.orgA}&tipoEvento=PLANILLA_ELIMINADA&limite=1000`, cookies.auditor);
  assert.strictEqual(t.status, 200);
  assert.ok(t.datos.eventos.some((e: any) => e.planilla_id === fx.planC && e.planilla_existe === false));
  assert.ok(t.datos.eventos.every((e: any) => e.organizacion_id === fx.orgA));
});

test('la bitácora transversal incluye eventos de varias organizaciones', async () => {
  const { status, datos } = await json('/api/auditoria/eventos?tipoEvento=CAMPO_CORREGIDO&limite=1000', cookies.auditor);
  assert.strictEqual(status, 200);
  const planillas = new Set(datos.eventos.map((e: any) => e.planilla_id));
  assert.ok(planillas.has(fx.planA) && planillas.has(fx.planB));
});

test('el auditor obtiene las organizaciones para el filtro', async () => {
  const { status, datos } = await json('/api/auditoria/organizaciones', cookies.auditor);
  assert.strictEqual(status, 200);
  const ids = datos.organizaciones.map((o: any) => o.id);
  assert.ok(ids.includes(fx.orgA) && ids.includes(fx.orgB));
});

test('el auditor recibe 403 en todas las rutas de /api/planillas', async () => {
  const id = fx.planA;
  const casos: [string, string][] = [
    ['GET', '/api/planillas'],
    ['POST', '/api/planillas'],
    ['GET', `/api/planillas/${id}`],
    ['GET', `/api/planillas/${id}/eventos`],
    ['GET', `/api/planillas/${id}/descargar`],
    ['PATCH', `/api/planillas/${id}/empleados/0`],
    ['POST', `/api/planillas/${id}/marcar-corregida`],
    ['DELETE', `/api/planillas/${id}`],
  ];
  for (const [method, ruta] of casos) {
    const r = await pedir(ruta, cookies.auditor, {
      method,
      ...(method === 'PATCH' ? { headers: { 'content-type': 'application/json' }, body: '{"campo":"nombre","valor":"X"}' } : {}),
    });
    assert.strictEqual(r.status, 403, `${method} ${ruta}`);
    await r.arrayBuffer();
  }
  const sigue = await pool.query('SELECT 1 FROM valia.planillas WHERE id = $1', [id]);
  assert.strictEqual(sigue.rowCount, 1, 'El DELETE del auditor no debe borrar nada');
});

test('un rol de empresa recibe 403 en /api/auditoria/*', async () => {
  for (const ruta of RUTAS_AUDITORIA()) {
    assert.strictEqual((await json(ruta, cookies.empresa)).status, 403, ruta);
  }
});

test('sin sesión, /api/auditoria/* responde 401', async () => {
  for (const ruta of RUTAS_AUDITORIA()) {
    assert.strictEqual((await json(ruta)).status, 401, ruta);
  }
});

test('el router de auditoría no declara POST, PATCH, PUT ni DELETE', async () => {
  const { auditoriaRouter } = require('../routes/auditoria');
  const rutas = (auditoriaRouter.stack as any[]).filter((capa) => capa.route);
  assert.ok(rutas.length >= 5, 'El router debe declarar las cinco rutas GET');
  for (const capa of rutas) {
    const metodos = Object.keys(capa.route.methods).filter((m) => capa.route.methods[m]);
    assert.deepStrictEqual(metodos, ['get'], `${capa.route.path} declara ${metodos.join(', ')}`);
  }
  // Y por HTTP: ninguna escritura llega a una ruta del auditor.
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    const r = await pedir(`/api/auditoria/planillas/${fx.planA}`, cookies.auditor, { method });
    assert.strictEqual(r.status, 404, method);
    await r.arrayBuffer();
  }
});
