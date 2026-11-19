-- VALIA Sprint 8 - Seguridad de usuarios (PB-17 organización activa, PB-13 bloqueo de acceso).
-- Ejecutar DESPUÉS de 009 con un administrador distinto de valia_app.
-- Se puede repetir sin error. Sin datos de usuarios, sesiones o planillas.
--
-- Qué cambia:
--   1. valia.sesiones.organizacion_activa_id: la organización activa vive en la sesión
--      (PB-17), no en lo que envíe el frontend. Nullable: las sesiones existentes no cambian.
--   2. valia.intentos_login: contador persistente de intentos fallidos (PB-13), para que el
--      límite sobreviva a reinicios y a varias instancias.
--   3. valia.eventos_sospechosos: registro de solo inserción (valia_app solo SELECT e INSERT;
--      un trigger rechaza UPDATE y DELETE, como en la bitácora de planillas).
BEGIN;

DO $$
BEGIN
  IF current_user = 'valia_app' THEN
    RAISE EXCEPTION 'La migración 010 requiere un administrador distinto de valia_app';
  END IF;
END $$;

-- 1. Organización activa de la sesión.
-- Si la organización se elimina, la sesión sigue viva sin organización activa.
ALTER TABLE valia.sesiones
    ADD COLUMN IF NOT EXISTS organizacion_activa_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fk_sesion_organizacion_activa'
       AND conrelid = 'valia.sesiones'::regclass
  ) THEN
    ALTER TABLE valia.sesiones
      ADD CONSTRAINT fk_sesion_organizacion_activa
      FOREIGN KEY (organizacion_activa_id)
      REFERENCES valia.organizaciones(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sesiones_organizacion_activa
    ON valia.sesiones(organizacion_activa_id);

-- 2. Límite de intentos de acceso persistente.
-- clave: identificador del bloqueo (por ejemplo correo normalizado o correo + IP).
CREATE TABLE IF NOT EXISTS valia.intentos_login (
    clave VARCHAR(320) PRIMARY KEY,
    contador INTEGER NOT NULL DEFAULT 0 CHECK (contador >= 0),
    inicio_ventana TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    bloqueado_hasta TIMESTAMPTZ,
    actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Para limpiar registros viejos sin recorrer la tabla.
CREATE INDEX IF NOT EXISTS idx_intentos_login_actualizado
    ON valia.intentos_login(actualizado);

-- 3. Eventos sospechosos (solo inserción).
-- usuario_id y organizacion_id son referencias históricas sin clave foránea, como
-- eventos_planilla.planilla_id desde 009: el evento se conserva y no impide borrar usuarios.
CREATE TABLE IF NOT EXISTS valia.eventos_sospechosos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo VARCHAR(60) NOT NULL,
    ip VARCHAR(45),
    user_agent TEXT,
    usuario_id UUID,
    organizacion_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eventos_sospechosos_fecha
    ON valia.eventos_sospechosos(fecha DESC);
CREATE INDEX IF NOT EXISTS idx_eventos_sospechosos_tipo_fecha
    ON valia.eventos_sospechosos(tipo, fecha DESC);

-- Reutiliza la función de 009 (rechaza UPDATE y DELETE, también a administradores).
DROP TRIGGER IF EXISTS trigger_proteger_eventos_sospechosos ON valia.eventos_sospechosos;
CREATE TRIGGER trigger_proteger_eventos_sospechosos
BEFORE UPDATE OR DELETE ON valia.eventos_sospechosos
FOR EACH ROW EXECUTE FUNCTION valia.proteger_eventos();

-- Permisos mínimos. Los privilegios por defecto de 007 darían ALL a valia_app: se retiran.
REVOKE ALL PRIVILEGES ON TABLE valia.eventos_sospechosos FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE valia.eventos_sospechosos FROM valia_app;
GRANT SELECT, INSERT ON TABLE valia.eventos_sospechosos TO valia_app;

REVOKE ALL PRIVILEGES ON TABLE valia.intentos_login FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE valia.intentos_login FROM valia_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE valia.intentos_login TO valia_app;

-- sesiones conserva lo que ya tiene valia_app (la aplicación inserta, lee y actualiza).

-- Comprobaciones finales: si algo no cuadra, se revierte toda la migración.
DO $$
BEGIN
  IF NOT has_table_privilege('valia_app', 'valia.eventos_sospechosos', 'SELECT')
     OR NOT has_table_privilege('valia_app', 'valia.eventos_sospechosos', 'INSERT') THEN
    RAISE EXCEPTION 'valia_app debe conservar SELECT e INSERT sobre eventos_sospechosos';
  END IF;

  IF has_table_privilege('valia_app', 'valia.eventos_sospechosos', 'UPDATE')
     OR has_table_privilege('valia_app', 'valia.eventos_sospechosos', 'DELETE')
     OR has_table_privilege('valia_app', 'valia.eventos_sospechosos', 'TRUNCATE')
     OR has_schema_privilege('valia_app', 'valia', 'CREATE') THEN
    RAISE EXCEPTION 'El runtime conserva privilegios administrativos o heredados; revisar roles';
  END IF;

  IF NOT (has_table_privilege('valia_app', 'valia.intentos_login', 'SELECT')
      AND has_table_privilege('valia_app', 'valia.intentos_login', 'INSERT')
      AND has_table_privilege('valia_app', 'valia.intentos_login', 'UPDATE')
      AND has_table_privilege('valia_app', 'valia.intentos_login', 'DELETE')) THEN
    RAISE EXCEPTION 'valia_app necesita SELECT, INSERT, UPDATE y DELETE sobre intentos_login';
  END IF;

  IF NOT has_column_privilege('valia_app', 'valia.sesiones', 'organizacion_activa_id', 'UPDATE') THEN
    RAISE EXCEPTION 'valia_app debe poder actualizar sesiones.organizacion_activa_id';
  END IF;
END $$;

COMMIT;

-- No volver a ejecutar 007 ni GRANT ALL sobre las tablas después de 010.
-- Límites conocidos:
--   - El trigger es por fila: no cubre TRUNCATE de un administrador (valia_app no lo tiene).
--   - El dueño de la tabla puede desactivar el trigger; valia_app no es dueño.
--   - Sin clave foránea, la base no valida usuario_id ni organizacion_id en eventos_sospechosos.
