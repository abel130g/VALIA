-- VALIA Sprint 7 - Bitácora íntegra (PB-12).
-- Ejecutar DESPUÉS de 008 con un administrador distinto de valia_app.
-- Se puede repetir sin error. Sin datos de usuarios, sesiones o planillas.
--
-- Qué cambia:
--   1. Se quita la clave foránea eventos_planilla -> planillas. Borrar una planilla
--      ya no borra sus eventos: planilla_id queda como referencia histórica.
--      ON DELETE SET NULL no sirve: planilla_id es NOT NULL y el trigger rechaza UPDATE.
--   2. El trigger rechaza también DELETE, no solo UPDATE, aunque lo intente
--      un administrador, mientras el trigger esté activo.
--   3. Se comprueba que valia_app conserva solo SELECT e INSERT sobre la bitácora.
BEGIN;

DO $$
BEGIN
  IF current_user = 'valia_app' THEN
    RAISE EXCEPTION 'La migración 009 requiere un administrador distinto de valia_app';
  END IF;
END $$;

-- 1. Los eventos sobreviven al borrado de su planilla.
-- 007 pudo dejar cualquiera de los dos nombres; se retiran ambos.
ALTER TABLE valia.eventos_planilla
    DROP CONSTRAINT IF EXISTS fk_evento_planilla,
    DROP CONSTRAINT IF EXISTS eventos_planilla_planilla_id_fkey;

COMMENT ON COLUMN valia.eventos_planilla.planilla_id IS
  'Referencia histórica a valia.planillas(id), sin clave foránea: el evento se conserva aunque la planilla se elimine.';

-- 2. Bitácora de solo inserción: ni UPDATE ni DELETE, sea quien sea el usuario.
-- CREATE OR REPLACE conserva el propietario que fijó 008.
CREATE OR REPLACE FUNCTION valia.proteger_eventos() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- El texto coincide con el que comprueba pruebas-sprint6.mjs (D-02).
    RAISE EXCEPTION 'Los eventos de auditoría no pueden ser modificados.';
  END IF;
  RAISE EXCEPTION 'Los eventos de auditoría no pueden ser eliminados.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_proteger_eventos ON valia.eventos_planilla;
CREATE TRIGGER trigger_proteger_eventos
BEFORE UPDATE OR DELETE ON valia.eventos_planilla
FOR EACH ROW EXECUTE FUNCTION valia.proteger_eventos();

-- 3. Comprobaciones finales: si algo no cuadra, se revierte toda la migración.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'valia.eventos_planilla'::regclass
       AND confrelid = 'valia.planillas'::regclass
       AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'eventos_planilla conserva una clave foránea hacia planillas';
  END IF;

  IF NOT has_table_privilege('valia_app', 'valia.eventos_planilla', 'SELECT')
     OR NOT has_table_privilege('valia_app', 'valia.eventos_planilla', 'INSERT') THEN
    RAISE EXCEPTION 'valia_app debe conservar SELECT e INSERT sobre eventos_planilla';
  END IF;

  IF has_table_privilege('valia_app', 'valia.eventos_planilla', 'UPDATE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'DELETE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'TRUNCATE')
     OR has_schema_privilege('valia_app', 'valia', 'CREATE') THEN
    RAISE EXCEPTION 'El runtime conserva privilegios administrativos o heredados; revisar roles';
  END IF;
END $$;

COMMIT;

-- No volver a ejecutar 007 después de 009: restauraría el ON DELETE CASCADE.
-- Consecuencias aceptadas (revisión de Seguridad en la MR):
--   - Sin clave foránea, la base ya no impide insertar eventos con un planilla_id
--     inexistente; lo controla el backend, que solo inserta para planillas propias.
--   - El trigger es por fila: no cubre TRUNCATE hecho por un administrador
--     (valia_app no tiene ese privilegio).
--   - El dueño de la tabla puede desactivar o borrar el trigger; valia_app no es dueño.
--   - Las claves hacia usuario_organizacion y organizaciones siguen: no se pueden
--     borrar un usuario de organización ni una organización con eventos.
