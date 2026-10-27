-- VALIA Sprint 6 - Restricción de operaciones directas sobre la bitácora.
-- Ejecutar DESPUÉS de 007 con un administrador distinto de valia_app.
-- Sin datos de usuarios, sesiones o planillas. No cambia el borrado por cascada.
BEGIN;

DO $$
BEGIN
  IF current_user = 'valia_app' THEN
    RAISE EXCEPTION 'La migración 008 requiere un administrador distinto de valia_app';
  END IF;
END $$;

-- El runtime no debe poder eliminar el esquema ni cambiar el trigger o su función.
ALTER SCHEMA valia OWNER TO CURRENT_USER;
ALTER TABLE valia.eventos_planilla OWNER TO CURRENT_USER;
ALTER FUNCTION valia.proteger_eventos() OWNER TO CURRENT_USER;

REVOKE ALL PRIVILEGES ON TABLE valia.eventos_planilla FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE valia.eventos_planilla FROM valia_app;
GRANT USAGE ON SCHEMA valia TO valia_app;
GRANT SELECT, INSERT ON TABLE valia.eventos_planilla TO valia_app;
REVOKE CREATE ON SCHEMA valia FROM valia_app, PUBLIC;

DO $$
BEGIN
  IF has_table_privilege('valia_app', 'valia.eventos_planilla', 'UPDATE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'DELETE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'TRUNCATE')
     OR has_schema_privilege('valia_app', 'valia', 'CREATE') THEN
    RAISE EXCEPTION 'El runtime conserva privilegios administrativos o heredados; revisar roles';
  END IF;
END $$;

COMMIT;

-- No volver a ejecutar 007 ni GRANT ALL sobre las tablas después de 008.
-- Conservación histórica: ON DELETE CASCADE sigue eliminando eventos al borrar
-- planillas. Resolver su política aparte, antes de afirmar inmutabilidad completa.
-- Producción: separar también propietario de la base y de las demás tablas del
-- runtime. Esta migración cierra operaciones directas de bitácora, no todo el DDL.
