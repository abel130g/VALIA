import test, { after } from 'node:test';
import assert from 'node:assert';
import { pool } from '../db/pool';

// Migración 010 (PB-17 y PB-13). valia_app no puede borrar los eventos que inserte
// esta prueba, por eso solo se comprueban permisos y esquema sin insertar filas.
after(async () => { await pool.end(); });

async function tienePrivilegio(tabla: string, privilegio: string): Promise<boolean> {
  const r = await pool.query(
    `SELECT has_table_privilege(current_user, $1, $2) AS ok`,
    [tabla, privilegio]
  );
  return r.rows[0].ok;
}

test('010: eventos_sospechosos es de solo inserción para valia_app', async () => {
  const usuario = (await pool.query('SELECT current_user AS u')).rows[0].u;
  assert.strictEqual(usuario, 'valia_app', 'La prueba debe correr con el rol de la aplicación');
  assert.ok(await tienePrivilegio('valia.eventos_sospechosos', 'SELECT'));
  assert.ok(await tienePrivilegio('valia.eventos_sospechosos', 'INSERT'));
  assert.strictEqual(await tienePrivilegio('valia.eventos_sospechosos', 'UPDATE'), false);
  assert.strictEqual(await tienePrivilegio('valia.eventos_sospechosos', 'DELETE'), false);
  assert.strictEqual(await tienePrivilegio('valia.eventos_sospechosos', 'TRUNCATE'), false);
});

test('010: intentos_login permite lectura y escritura completa a valia_app', async () => {
  for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
    assert.ok(await tienePrivilegio('valia.intentos_login', p), `Falta ${p} sobre intentos_login`);
  }
});

test('010: sesiones.organizacion_activa_id existe, es nullable y apunta a organizaciones', async () => {
  const col = await pool.query(
    `SELECT is_nullable, data_type FROM information_schema.columns
      WHERE table_schema = 'valia' AND table_name = 'sesiones' AND column_name = 'organizacion_activa_id'`
  );
  assert.strictEqual(col.rowCount, 1, 'Falta la columna sesiones.organizacion_activa_id');
  assert.strictEqual(col.rows[0].is_nullable, 'YES');
  assert.strictEqual(col.rows[0].data_type, 'uuid');
  const fk = await pool.query(
    `SELECT 1 FROM pg_constraint
      WHERE conrelid = 'valia.sesiones'::regclass AND contype = 'f'
        AND confrelid = 'valia.organizaciones'::regclass
        AND conname = 'fk_sesion_organizacion_activa'`
  );
  assert.strictEqual(fk.rowCount, 1);
});

test('010: el trigger protege eventos_sospechosos', async () => {
  const t = await pool.query(
    `SELECT 1 FROM pg_trigger
      WHERE tgrelid = 'valia.eventos_sospechosos'::regclass
        AND tgname = 'trigger_proteger_eventos_sospechosos' AND NOT tgisinternal`
  );
  assert.strictEqual(t.rowCount, 1);
});
