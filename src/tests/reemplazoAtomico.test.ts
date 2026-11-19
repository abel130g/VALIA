// PB-12, fase 2: reemplazo atómico de planillas.
// Primer import a propósito: fija STORAGE_DIR en una carpeta temporal antes de
// que se cargue huella.ts, para no escribir originales de prueba en storage/.
import { STORAGE } from './apoyo/almacenTemporal';
import test, { after, before } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'crypto';
import { existsSync, writeFileSync, rmSync } from 'fs';
import * as path from 'path';
import { pool } from '../db/pool';
import { guardarPlanillaProcesada } from '../repositories/persistenciaplanilla';
import { buscarPlanillaReemplazable } from '../repositories/planillaAppRepository';

// Como en trazabilidad.test.ts: los eventos no se pueden borrar (009), así que
// las pruebas usan el usuario y la organización del seed de desarrollo.
const EMAIL_SEED = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
let orgId = '';
let userOrgId = '';
const creadas: string[] = [];

before(async () => {
  const r = await pool.query(
    `SELECT uo.id, uo.organizacion_id
       FROM valia.usuario_organizacion uo
       JOIN valia.usuarios u ON u.id = uo.usuario_id
      WHERE LOWER(u.email) = LOWER($1) AND uo.estado = 'ACTIVA'`,
    [EMAIL_SEED]
  );
  assert.strictEqual(r.rowCount, 1, 'Falta el usuario del seed de desarrollo (003_seed_dev.sql)');
  userOrgId = r.rows[0].id;
  orgId = r.rows[0].organizacion_id;
});

after(async () => {
  // Solo se retiran las planillas; sus eventos se quedan en la bitácora (009).
  await pool.query('DELETE FROM valia.planillas WHERE id = ANY($1)', [creadas]);
  await pool.end();
  rmSync(STORAGE, { recursive: true, force: true });
});

const actor = () => ({
  usuarioOrganizacionId: userOrgId,
  ip: '127.0.0.1',
  userAgent: 'prueba-automatizada-pb12-reemplazo',
  rolSnapshot: 'PRUEBA',
});

/** Carga una planilla vacía por el mismo camino que POST /api/planillas. */
async function cargar(
  nombreArchivo: string,
  opciones: { completada?: boolean; reemplaza?: { planillaId: string; datos: ReturnType<typeof actor> } } = {}
) {
  const id = randomUUID();
  creadas.push(id);
  const r = await guardarPlanillaProcesada({
    idAlmacen: id,
    organizacionId: orgId,
    usuarioOrganizacionId: userOrgId,
    empleados: [],
    nombreArchivo,
    buffer: Buffer.from(`contenido de ${id}`),
    periodo: '2026-10',
    snapshot: {
      id, nombreEmpresa: 'Prueba PB-12', periodo: '2026-10', nombreArchivo,
      fechaCarga: new Date().toISOString(), estado: 'pendiente',
      totalEmpleados: 0, totalErrores: 0, empleados: [], filas: [], errores: [],
      // Con anomalías la planilla queda PENDIENTE (reemplazable); sin ellas, COMPLETADA.
      totalAnomalias: opciones.completada ? 0 : 1,
    },
    reemplaza: opciones.reemplaza,
  });
  return { ...r, id };
}

const original = (id: string) => path.join(STORAGE, 'originales', id);

async function existePlanilla(id: string) {
  const r = await pool.query('SELECT 1 FROM valia.planillas WHERE id = $1', [id]);
  return r.rowCount === 1;
}

async function eventos(id: string) {
  const r = await pool.query(
    'SELECT tipo_evento, metadata, ip, user_agent FROM valia.eventos_planilla WHERE planilla_id = $1',
    [id]
  );
  return r.rows;
}

test('PB-12 - El duplicado se busca por nombre, organización y estado', async () => {
  const nombre = `prueba-reemplazo-${randomUUID()}.csv`;
  const pendiente = await cargar(nombre);
  const completada = await cargar(`completada-${nombre}`, { completada: true });

  assert.strictEqual(await buscarPlanillaReemplazable(orgId, nombre.toUpperCase()), pendiente.id,
    'Encuentra la pendiente sin distinguir mayúsculas');
  assert.strictEqual(await buscarPlanillaReemplazable(randomUUID(), nombre), null,
    'Otra organización no la ve');
  assert.strictEqual(await buscarPlanillaReemplazable(orgId, `completada-${nombre}`), completada.id,
    'Una planilla completada también es reemplazable (deuda técnica S7)');
});

test('Deuda S7 regresión - Subir de nuevo una planilla completada la reemplaza, no la duplica', async () => {
  const nombre = `prueba-completada-${randomUUID()}.csv`;
  const vieja = await cargar(nombre, { completada: true });

  const duplicadaId = await buscarPlanillaReemplazable(orgId, nombre);
  assert.strictEqual(duplicadaId, vieja.id);

  const nueva = await cargar(nombre, {
    completada: true,
    reemplaza: { planillaId: duplicadaId!, datos: actor() },
  });

  assert.strictEqual(nueva.reemplazada, true, 'La carga informa que reemplazó');
  assert.strictEqual(await existePlanilla(vieja.id), false, 'La completada anterior ya no está');
  assert.strictEqual(existsSync(original(vieja.id)), false);
  assert.strictEqual(await existePlanilla(nueva.id), true);
  const n = await pool.query(
    `SELECT count(*)::int AS n FROM valia.planillas
      WHERE organizacion_id = $1 AND LOWER(nombre_archivo_original) = LOWER($2)`,
    [orgId, nombre]
  );
  assert.strictEqual(n.rows[0].n, 1, 'Queda una sola planilla con ese nombre');
  const ev = (await eventos(vieja.id)).find((e) => e.tipo_evento === 'PLANILLA_ELIMINADA');
  assert.strictEqual(ev?.metadata.motivo, 'reemplazo', 'La bitácora conserva el borrado por reemplazo');
});

test('PB-12 regresión - Reemplazo atómico: la nueva sustituye a la anterior', async () => {
  const nombre = `prueba-reemplazo-${randomUUID()}.csv`;
  const vieja = await cargar(nombre);
  const eventosViejos = (await eventos(vieja.id)).length;

  const nueva = await cargar(nombre, { reemplaza: { planillaId: vieja.id, datos: actor() } });

  assert.strictEqual(nueva.reemplazada, true);
  assert.strictEqual(await existePlanilla(vieja.id), false, 'La anterior se borró de la BD');
  assert.strictEqual(existsSync(original(vieja.id)), false, 'Su original se borró tras el COMMIT');
  assert.strictEqual(await existePlanilla(nueva.id), true);
  assert.strictEqual(existsSync(original(nueva.id)), true);

  const evViejos = await eventos(vieja.id);
  assert.strictEqual(evViejos.length, eventosViejos + 1, 'Se conservan los eventos de la anterior más el de borrado');
  const eliminada = evViejos.find((e) => e.tipo_evento === 'PLANILLA_ELIMINADA');
  assert.ok(eliminada);
  assert.strictEqual(eliminada.metadata.motivo, 'reemplazo');
  assert.strictEqual(eliminada.metadata.reemplazadaPor, nueva.id);
  assert.strictEqual(eliminada.ip, '127.0.0.1');

  const reemplazo = (await eventos(nueva.id)).filter((e) => e.tipo_evento === 'PLANILLA_REEMPLAZADA');
  assert.strictEqual(reemplazo.length, 1);
  assert.strictEqual(reemplazo[0].metadata.reemplazaA, vieja.id);
  assert.strictEqual(reemplazo[0].user_agent, 'prueba-automatizada-pb12-reemplazo');
});

test('PB-12 regresión - Reemplazo atómico: un fallo dentro de la transacción no pierde la anterior', async () => {
  const nombre = `prueba-reemplazo-${randomUUID()}.csv`;
  const vieja = await cargar(nombre);
  const eventosViejos = (await eventos(vieja.id)).length;
  const idNueva = randomUUID();

  // Fallo forzado en el último paso de la transacción: el evento PLANILLA_ELIMINADA
  // se escribe después de insertar la nueva y de hacer el DELETE de la anterior.
  // Un usuario_organizacion_id inexistente viola fk_evento_usuario_org (23503).
  await assert.rejects(
    guardarPlanillaProcesada({
      idAlmacen: idNueva,
      organizacionId: orgId,
      usuarioOrganizacionId: userOrgId,
      empleados: [],
      nombreArchivo: nombre,
      buffer: Buffer.from('versión nueva'),
      periodo: '2026-10',
      snapshot: {
        id: idNueva, nombreEmpresa: 'Prueba PB-12', periodo: '2026-10', nombreArchivo: nombre,
        fechaCarga: new Date().toISOString(), estado: 'pendiente',
        totalEmpleados: 0, totalErrores: 0, empleados: [], filas: [], errores: [], totalAnomalias: 1,
      },
      reemplaza: { planillaId: vieja.id, datos: { ...actor(), usuarioOrganizacionId: randomUUID() } },
    }),
    (e: any) => e.code === '23503'
  );
  creadas.push(idNueva); // por si acaso, para la limpieza

  assert.strictEqual(await existePlanilla(vieja.id), true, 'La anterior sigue en la BD');
  assert.strictEqual(existsSync(original(vieja.id)), true, 'Su original sigue en storage/originales');
  assert.strictEqual((await eventos(vieja.id)).length, eventosViejos, 'Sin eventos nuevos en la anterior');
  assert.strictEqual(await existePlanilla(idNueva), false, 'La nueva no quedó en la BD');
  assert.strictEqual(existsSync(original(idNueva)), false, 'No queda archivo huérfano de la nueva');
  assert.strictEqual((await eventos(idNueva)).length, 0, 'La nueva no dejó eventos');
});

test('PB-12 - Si la anterior está ALTERADA se conserva y la nueva entra como carga normal', async () => {
  const nombre = `prueba-reemplazo-${randomUUID()}.csv`;
  const vieja = await cargar(nombre);
  // Se manipula el original en disco: la reverificación previa lo marca ALTERADA.
  writeFileSync(original(vieja.id), 'contenido manipulado');

  const nueva = await cargar(nombre, { reemplaza: { planillaId: vieja.id, datos: actor() } });

  assert.strictEqual(nueva.reemplazada, false);
  assert.strictEqual(await existePlanilla(vieja.id), true, 'La anterior se conserva como evidencia');
  assert.strictEqual(existsSync(original(vieja.id)), true);
  assert.strictEqual(await existePlanilla(nueva.id), true);
  const tipos = (await eventos(vieja.id)).map((e) => e.tipo_evento);
  assert.ok(!tipos.includes('PLANILLA_ELIMINADA'));
  const tiposNueva = (await eventos(nueva.id)).map((e) => e.tipo_evento);
  assert.ok(!tiposNueva.includes('PLANILLA_REEMPLAZADA'));
});
