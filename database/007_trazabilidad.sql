-- ============================================================
-- VALIA - Correcciones de Base de Datos y Trazabilidad (Sprint 6)
-- ============================================================

BEGIN;

-- ============================================================
-- 1. PERMISOS AL USUARIO DE LA APLICACIÓN
-- ============================================================
-- Asegura que el backend pueda leer/escribir en las tablas creadas
GRANT ALL PRIVILEGES ON SCHEMA valia TO valia_app;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA valia TO valia_app;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA valia TO valia_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA valia GRANT ALL ON TABLES TO valia_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA valia GRANT ALL ON SEQUENCES TO valia_app;

-- ============================================================
-- 2. CORRECCIÓN DE LLAVES FORÁNEAS (Borrado en Cascada)
-- ============================================================
-- Elimina tanto los nombres históricos como los nombres generados por
-- PostgreSQL para evitar llaves foráneas duplicadas al ejecutar la migración.

ALTER TABLE valia.usuario_organizacion
    DROP CONSTRAINT IF EXISTS fk_uo_usuario,
    DROP CONSTRAINT IF EXISTS usuario_organizacion_usuario_id_fkey,
    ADD CONSTRAINT fk_uo_usuario
    FOREIGN KEY (usuario_id)
    REFERENCES valia.usuarios(id) ON DELETE CASCADE;

ALTER TABLE valia.usuario_organizacion
    DROP CONSTRAINT IF EXISTS fk_uo_organizacion,
    DROP CONSTRAINT IF EXISTS usuario_organizacion_organizacion_id_fkey,
    ADD CONSTRAINT fk_uo_organizacion
    FOREIGN KEY (organizacion_id)
    REFERENCES valia.organizaciones(id) ON DELETE CASCADE;

ALTER TABLE valia.planillas
    DROP CONSTRAINT IF EXISTS fk_planilla_usuario_organizacion,
    DROP CONSTRAINT IF EXISTS planillas_cargada_por_usuario_organizacion_id_fkey,
    ADD CONSTRAINT fk_planilla_usuario_organizacion
    FOREIGN KEY (cargada_por_usuario_organizacion_id)
    REFERENCES valia.usuario_organizacion(id) ON DELETE CASCADE;

ALTER TABLE valia.eventos_planilla
    DROP CONSTRAINT IF EXISTS fk_evento_planilla,
    DROP CONSTRAINT IF EXISTS eventos_planilla_planilla_id_fkey,
    ADD CONSTRAINT fk_evento_planilla
    FOREIGN KEY (planilla_id)
    REFERENCES valia.planillas(id) ON DELETE CASCADE;

-- ============================================================
-- 3. RESTRICCIÓN UNIQUE PARA ON CONFLICT (Error de edición)
-- ============================================================
-- La tabla de datos patronales debe tener UNIQUE en planilla_id 
-- para que funcione el guardado de metadatos (ON CONFLICT)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'datos_patronales_reportados_planilla_id_key'
          AND conrelid = 'valia.datos_patronales_reportados'::regclass
    ) THEN
        ALTER TABLE valia.datos_patronales_reportados
            ADD CONSTRAINT datos_patronales_reportados_planilla_id_key 
            UNIQUE (planilla_id);
    END IF;
END $$;

-- ============================================================
-- 4. TRIGGER DE INMUTABILIDAD (Protección de Auditoría)
-- ============================================================
-- Impide que se modifiquen los eventos, pero permite borrarlos en cascada
DROP TRIGGER IF EXISTS trigger_proteger_eventos ON valia.eventos_planilla;
DROP FUNCTION IF EXISTS valia.proteger_eventos();

CREATE OR REPLACE FUNCTION valia.proteger_eventos() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Los eventos de auditoría no pueden ser modificados.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_proteger_eventos
BEFORE UPDATE ON valia.eventos_planilla
FOR EACH ROW EXECUTE FUNCTION valia.proteger_eventos();

COMMIT;
