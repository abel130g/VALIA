import test, { after, before } from 'node:test';
import assert from 'node:assert';
import { guardarEvento, listarEventos } from '../repositories/eventoRepository';
import { eliminarPlanillaPersistida } from '../repositories/persistenciaplanilla';
import { pool } from '../db/pool';
import { randomUUID } from 'crypto';

// Desde la migración 009 los eventos sobreviven al borrado de su planilla y
// valia_app no puede borrarlos: los eventos que crean estas pruebas se quedan
// en la bitácora a propósito. Por eso cuelgan del usuario y la organización del
// seed de desarrollo (003) en lugar de crear unos nuevos que luego no se podrían borrar.
const EMAIL_SEED = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
let orgId = '';
let userOrgId = '';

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

after(async () => { await pool.end(); });

async function crearPlanilla(estado: 'PENDIENTE' | 'COMPLETADA', integridad: 'VERIFICADA' | 'ALTERADA' = 'VERIFICADA') {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO valia.planillas
       (id, organizacion_id, cargada_por_usuario_organizacion_id, estado_id,
        nombre_archivo_original, formato, hash_original, periodo_mes, periodo_anio, estado_integridad)
     VALUES ($1, $2, $3, (SELECT id FROM valia.estados_planilla WHERE codigo = $4),
             $5, 'csv', 'abcdef0123456789', 3, 2026, $6)`,
    [id, orgId, userOrgId, estado, `prueba-pb12-${id}.csv`, integridad]
  );
  return id;
}

async function contarEventos(planillaId: string): Promise<number> {
  const r = await pool.query(
    'SELECT COUNT(*)::int AS n FROM valia.eventos_planilla WHERE planilla_id = $1',
    [planillaId]
  );
  return r.rows[0].n;
}

async function existePlanilla(id: string): Promise<boolean> {
  const r = await pool.query('SELECT 1 FROM valia.planillas WHERE id = $1', [id]);
  return r.rowCount === 1;
}

const datosBorrado = {
  ip: '127.0.0.1',
  userAgent: 'prueba-automatizada-pb12',
  rolSnapshot: 'PRUEBA',
  motivo: 'eliminacion' as const,
};

test('Sprint 6 QA - Debe registrar un evento de carga correctamente', async (t) => {
  const planillaId = await crearPlanilla('PENDIENTE');
  try {
    await guardarEvento({
      planillaId: planillaId,
      organizacionId: orgId,
      tipoEvento: "PRUEBA_QA_CARGA",
      descripcion: "Evento generado por prueba automatizada",
      metadata: { test: true }
    });

    const eventos = await listarEventos(planillaId, orgId);
    const eventoPrueba = eventos.find(e => e.tipo_evento === "PRUEBA_QA_CARGA");

    assert.ok(eventoPrueba, "El evento debería existir en la base de datos");
    assert.strictEqual(eventoPrueba.tipo_actor, "SISTEMA", "El actor debería ser SISTEMA");
  } finally {
    // Solo se retira la planilla; su evento queda en la bitácora (009).
    await pool.query(`DELETE FROM valia.planillas WHERE id = $1`, [planillaId]);
  }

  t.diagnostic(`Evento verificado; la planilla de prueba se retiró y su evento se conserva.`);
});

test('PB-12 regresión - Borrado con conservación de eventos', async () => {
  const planillaId = await crearPlanilla('PENDIENTE');
  try {
    for (const tipoEvento of ['PRUEBA_PB12_CARGA', 'PRUEBA_PB12_CORRECCION']) {
      await guardarEvento({ planillaId, usuarioOrganizacionId: userOrgId, organizacionId: orgId, tipoEvento });
    }
    const antes = await contarEventos(planillaId);
    assert.strictEqual(antes, 2);

    const r = await eliminarPlanillaPersistida(planillaId, orgId, { usuarioOrganizacionId: userOrgId, ...datosBorrado });

    assert.deepStrictEqual(r, { eliminada: true, rutaArchivo: null });
    assert.strictEqual(await existePlanilla(planillaId), false, 'La planilla debería haberse eliminado');
    assert.strictEqual(await contarEventos(planillaId), antes + 1, 'Se conservan los eventos previos más el de borrado');

    const ev = (await pool.query(
      `SELECT * FROM valia.eventos_planilla WHERE planilla_id = $1 AND tipo_evento = 'PLANILLA_ELIMINADA'`,
      [planillaId]
    )).rows;
    assert.strictEqual(ev.length, 1);
    assert.strictEqual(ev[0].usuario_organizacion_id, userOrgId);
    assert.strictEqual(ev[0].organizacion_id, orgId);
    assert.strictEqual(ev[0].tipo_actor, 'USUARIO');
    assert.strictEqual(ev[0].ip, '127.0.0.1');
    assert.strictEqual(ev[0].user_agent, 'prueba-automatizada-pb12');
    assert.strictEqual(ev[0].rol_snapshot, 'PRUEBA');
    assert.deepStrictEqual(ev[0].metadata, {
      motivo: 'eliminacion',
      nombreArchivo: `prueba-pb12-${planillaId}.csv`,
      periodo: '2026-03',
      estado: 'PENDIENTE',
      huella: 'abcdef01',
    });
  } finally {
    // Si la prueba falla (p. ej. base sin la 009), no deja la planilla de prueba.
    await pool.query('DELETE FROM valia.planillas WHERE id = $1', [planillaId]);
  }
});

test('PB-12 - No se elimina una planilla completada ni una alterada', async () => {
  const completada = await crearPlanilla('COMPLETADA');
  const alterada = await crearPlanilla('PENDIENTE', 'ALTERADA');
  try {
    for (const [id, motivo] of [[completada, 'COMPLETADA'], [alterada, 'ALTERADA']] as const) {
      const r = await eliminarPlanillaPersistida(id, orgId, { usuarioOrganizacionId: userOrgId, ...datosBorrado });
      assert.deepStrictEqual(r, { eliminada: false, motivo });
      assert.strictEqual(await existePlanilla(id), true, `La planilla ${motivo} no debería borrarse`);
      assert.strictEqual(await contarEventos(id), 0, 'Un borrado rechazado no deja evento');
    }
  } finally {
    await pool.query('DELETE FROM valia.planillas WHERE id = ANY($1)', [[completada, alterada]]);
  }
});

test('PB-12 - Otra organización no puede borrar la planilla', async () => {
  const planillaId = await crearPlanilla('PENDIENTE');
  try {
    const r = await eliminarPlanillaPersistida(planillaId, randomUUID(), { usuarioOrganizacionId: userOrgId, ...datosBorrado });
    assert.deepStrictEqual(r, { eliminada: false, motivo: 'NO_ENCONTRADA' });
    assert.strictEqual(await existePlanilla(planillaId), true);
  } finally {
    await pool.query('DELETE FROM valia.planillas WHERE id = $1', [planillaId]);
  }
});

test('PB-12 - La aplicación no puede borrar ni modificar eventos', async () => {
  const planillaId = await crearPlanilla('PENDIENTE');
  try {
    await guardarEvento({ planillaId, organizacionId: orgId, tipoEvento: 'PRUEBA_PB12_INMUTABLE' });
    await assert.rejects(
      pool.query('DELETE FROM valia.eventos_planilla WHERE planilla_id = $1', [planillaId]),
      (e: any) => e.code === '42501'
    );
    await assert.rejects(
      pool.query(`UPDATE valia.eventos_planilla SET descripcion = 'MANIPULADO' WHERE planilla_id = $1`, [planillaId]),
      (e: any) => e.code === '42501'
    );
    assert.strictEqual(await contarEventos(planillaId), 1);
  } finally {
    await pool.query('DELETE FROM valia.planillas WHERE id = $1', [planillaId]);
  }
});
