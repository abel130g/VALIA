import test, { after } from 'node:test';
import assert from 'node:assert';
import { guardarEvento, listarEventos } from '../repositories/eventoRepository';
import { pool } from '../db/pool';
import { randomUUID } from 'crypto';

after(async () => { await pool.end(); });

test('Sprint 6 QA - Debe registrar un evento de carga correctamente', async (t) => {
  const userId = randomUUID();
  const orgId = randomUUID();
  const userOrgId = randomUUID();
  const planillaId = randomUUID();

  const uniqueEmail = `test-qa-${userId}@valia.com`;

  try {
    await pool.query(
      `INSERT INTO valia.usuarios (id, nombres, apellidos, email, password_hash, estado)
       VALUES ($1, 'Test', 'QA', $2, 'dummy', 'ACTIVO')`,
      [userId, uniqueEmail]
    );

    await pool.query(
      `INSERT INTO valia.organizaciones (id, tipo, razon_social, estado)
       VALUES ($1, 'EMPRESA', 'ORG TEST QA', 'ACTIVA')`,
      [orgId]
    );

    await pool.query(
      `INSERT INTO valia.usuario_organizacion (id, usuario_id, organizacion_id, estado)
       VALUES ($1, $2, $3, 'ACTIVA')`,
      [userOrgId, userId, orgId]
    );

    await pool.query(
      `INSERT INTO valia.planillas
        (id, organizacion_id, cargada_por_usuario_organizacion_id, estado_id, nombre_archivo_original, formato)
       VALUES ($1, $2, $3, 1, 'test.csv', 'csv')`,
      [planillaId, orgId, userOrgId]
    );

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
    // El DELETE de la planilla limpia sus eventos mediante ON DELETE CASCADE.
    // No requiere permiso de DELETE directo sobre la bitácora.
    await pool.query(`DELETE FROM valia.planillas WHERE id = $1`, [planillaId]);
    await pool.query(`DELETE FROM valia.usuario_organizacion WHERE id = $1`, [userOrgId]);
    await pool.query(`DELETE FROM valia.organizaciones WHERE id = $1`, [orgId]);
    await pool.query(`DELETE FROM valia.usuarios WHERE id = $1`, [userId]);

  }

  t.diagnostic(`Evento verificado correctamente y datos de prueba retirados.`);
});
