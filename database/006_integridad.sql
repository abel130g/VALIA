ALTER TABLE valia.planillas
  ADD COLUMN IF NOT EXISTS estado_integridad  VARCHAR(20),
  ADD COLUMN IF NOT EXISTS fecha_verificacion TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_planilla_estado_integridad') THEN
    ALTER TABLE valia.planillas
      ADD CONSTRAINT ck_planilla_estado_integridad
      CHECK (estado_integridad IS NULL OR estado_integridad IN ('VERIFICADA','ALTERADA'));
  END IF;
END $$;