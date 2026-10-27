-- PROPUESTA para Miriam/Diego. No aplicada automáticamente ni numerada como migración.
-- Incorporar a la migración acordada; ejecutar con un administrador distinto de valia_app.
-- No contiene usuarios, contraseñas, sesiones ni planillas.
-- Cambia propiedad del esquema/bitácora y restringe operaciones directas del runtime.
-- No impide la eliminación INDIRECTA de eventos por ON DELETE CASCADE de planillas.
-- La política de conservación histórica debe acordarse por separado.
BEGIN;
DO $$
BEGIN
  IF current_user = 'valia_app' THEN
    RAISE EXCEPTION 'Ejecutar con un administrador distinto del rol de la aplicación';
  END IF;
END $$;

ALTER SCHEMA valia OWNER TO CURRENT_USER;
ALTER TABLE valia.eventos_planilla OWNER TO CURRENT_USER;
REVOKE ALL PRIVILEGES ON TABLE valia.eventos_planilla FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE valia.eventos_planilla FROM valia_app;
GRANT USAGE ON SCHEMA valia TO valia_app;
GRANT SELECT, INSERT ON TABLE valia.eventos_planilla TO valia_app;
REVOKE CREATE ON SCHEMA valia FROM valia_app, PUBLIC;

-- Revisar membresías y permisos heredados además de estos permisos directos.
DO $$
BEGIN
  IF has_table_privilege('valia_app', 'valia.eventos_planilla', 'UPDATE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'DELETE')
     OR has_table_privilege('valia_app', 'valia.eventos_planilla', 'TRUNCATE') THEN
    RAISE EXCEPTION 'El rol conserva permisos heredados; revisar membresías antes de aplicar';
  END IF;
END $$;
COMMIT;

-- Comprobar con la conexión real de valia_app mediante pruebas-sprint6.mjs (D-01).
-- No ejecutar luego GRANT ALL ON ALL TABLES, pues volvería a conceder los permisos.
-- El administrador que ejecute migraciones conserva permisos de mantenimiento.
-- Separar también la propiedad de la base/otras tablas del runtime para producción.
