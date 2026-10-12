-- VALIA - Esquema inicial de base de datos
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS valia;

CREATE TABLE IF NOT EXISTS valia.usuarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'ACTIVO',
    ultimo_acceso TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS valia.organizaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo VARCHAR(30) NOT NULL,
    razon_social VARCHAR(255) NOT NULL,
    ruc VARCHAR(50),
    dv VARCHAR(10),
    numero_patronal VARCHAR(50),
    estado VARCHAR(20) NOT NULL DEFAULT 'ACTIVA',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS valia.roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(50) NOT NULL UNIQUE,
    nombre VARCHAR(100) NOT NULL,
    sector_aplicable VARCHAR(20),
    descripcion TEXT
);

CREATE TABLE IF NOT EXISTS valia.estados_planilla (
    id SMALLSERIAL PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,
    nombre VARCHAR(50) NOT NULL,
    descripcion TEXT,
    orden SMALLINT NOT NULL
);

CREATE TABLE IF NOT EXISTS valia.usuario_organizacion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL,
    organizacion_id UUID NOT NULL,
    cargo VARCHAR(150),
    estado VARCHAR(20) NOT NULL DEFAULT 'ACTIVA',
    fecha_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_uo_usuario FOREIGN KEY (usuario_id) REFERENCES valia.usuarios(id),
    CONSTRAINT fk_uo_organizacion FOREIGN KEY (organizacion_id) REFERENCES valia.organizaciones(id),
    CONSTRAINT uq_usuario_organizacion UNIQUE (usuario_id, organizacion_id)
);

CREATE TABLE IF NOT EXISTS valia.usuario_organizacion_rol (
    usuario_organizacion_id UUID NOT NULL,
    rol_id UUID NOT NULL,
    PRIMARY KEY (usuario_organizacion_id, rol_id),
    CONSTRAINT fk_uor_usuario_organizacion FOREIGN KEY (usuario_organizacion_id)
        REFERENCES valia.usuario_organizacion(id) ON DELETE CASCADE,
    CONSTRAINT fk_uor_rol FOREIGN KEY (rol_id) REFERENCES valia.roles(id)
);

CREATE TABLE IF NOT EXISTS valia.planillas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizacion_id UUID NOT NULL,
    cargada_por_usuario_organizacion_id UUID NOT NULL,
    estado_id SMALLINT NOT NULL,
    nombre_archivo_original VARCHAR(255) NOT NULL,
    formato VARCHAR(20) NOT NULL,
    tamano_bytes BIGINT,
    hash_original TEXT,
    ruta_archivo TEXT,
    periodo_mes SMALLINT,
    periodo_anio SMALLINT,
    fecha_carga TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_planilla_organizacion FOREIGN KEY (organizacion_id)
        REFERENCES valia.organizaciones(id),
    CONSTRAINT fk_planilla_usuario_organizacion FOREIGN KEY (cargada_por_usuario_organizacion_id)
        REFERENCES valia.usuario_organizacion(id),
    CONSTRAINT fk_planilla_estado FOREIGN KEY (estado_id)
        REFERENCES valia.estados_planilla(id),
    CONSTRAINT ck_planilla_periodo_mes CHECK (periodo_mes IS NULL OR periodo_mes BETWEEN 1 AND 12)
);

CREATE TABLE IF NOT EXISTS valia.datos_patronales_reportados (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    planilla_id UUID NOT NULL UNIQUE,
    razon_social_reportada VARCHAR(255),
    ruc_reportado VARCHAR(50),
    dv_reportado VARCHAR(10),
    numero_patronal_reportado VARCHAR(50),
    periodo_reportado VARCHAR(20),
    datos_adicionales JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_dpr_planilla FOREIGN KEY (planilla_id)
        REFERENCES valia.planillas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS valia.registros_planilla (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    planilla_id UUID NOT NULL,
    numero_fila INTEGER,
    tipo_documento VARCHAR(30),
    numero_documento VARCHAR(50),
    nombre_completo VARCHAR(255),
    datos_extraidos JSONB,
    datos_normalizados JSONB,
    estado_validacion VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_registro_planilla FOREIGN KEY (planilla_id)
        REFERENCES valia.planillas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS valia.resultado_planilla (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    planilla_id UUID NOT NULL,
    numero_version INTEGER NOT NULL,
    total_registros INTEGER NOT NULL DEFAULT 0,
    registros_validos INTEGER NOT NULL DEFAULT 0,
    registros_con_error INTEGER NOT NULL DEFAULT 0,
    total_advertencias INTEGER NOT NULL DEFAULT 0,
    archivo_resultado TEXT,
    fecha_inicio TIMESTAMPTZ,
    fecha_fin TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_resultado_planilla FOREIGN KEY (planilla_id)
        REFERENCES valia.planillas(id) ON DELETE CASCADE,
    CONSTRAINT uq_resultado_version UNIQUE (planilla_id, numero_version)
);

CREATE TABLE IF NOT EXISTS valia.eventos_planilla (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    planilla_id UUID NOT NULL,
    usuario_organizacion_id UUID,
    organizacion_id UUID,
    rol_snapshot VARCHAR(100),
    tipo_actor VARCHAR(30) NOT NULL,
    tipo_evento VARCHAR(100) NOT NULL,
    estado_anterior_id SMALLINT,
    estado_nuevo_id SMALLINT,
    descripcion TEXT,
    ip VARCHAR(45),
    user_agent TEXT,
    metadata JSONB,
    fecha_evento TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_evento_planilla FOREIGN KEY (planilla_id)
        REFERENCES valia.planillas(id) ON DELETE CASCADE,
    CONSTRAINT fk_evento_usuario_org FOREIGN KEY (usuario_organizacion_id)
        REFERENCES valia.usuario_organizacion(id),
    CONSTRAINT fk_evento_organizacion FOREIGN KEY (organizacion_id)
        REFERENCES valia.organizaciones(id),
    CONSTRAINT fk_evento_estado_anterior FOREIGN KEY (estado_anterior_id)
        REFERENCES valia.estados_planilla(id),
    CONSTRAINT fk_evento_estado_nuevo FOREIGN KEY (estado_nuevo_id)
        REFERENCES valia.estados_planilla(id)
);

CREATE TABLE IF NOT EXISTS valia.sesiones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL,
    refresh_token_hash TEXT,
    ip VARCHAR(45),
    user_agent TEXT,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_expiracion TIMESTAMPTZ NOT NULL,
    fecha_revocacion TIMESTAMPTZ,
    CONSTRAINT fk_sesion_usuario FOREIGN KEY (usuario_id)
        REFERENCES valia.usuarios(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_planillas_organizacion
    ON valia.planillas(organizacion_id);
CREATE INDEX IF NOT EXISTS idx_planillas_cargada_por
    ON valia.planillas(cargada_por_usuario_organizacion_id);
CREATE INDEX IF NOT EXISTS idx_planillas_estado
    ON valia.planillas(estado_id);
CREATE INDEX IF NOT EXISTS idx_registros_planilla_planilla
    ON valia.registros_planilla(planilla_id);
CREATE INDEX IF NOT EXISTS idx_resultado_planilla_planilla
    ON valia.resultado_planilla(planilla_id);
CREATE INDEX IF NOT EXISTS idx_eventos_planilla_planilla_fecha
    ON valia.eventos_planilla(planilla_id, fecha_evento);
CREATE INDEX IF NOT EXISTS idx_sesiones_usuario
    ON valia.sesiones(usuario_id);

COMMIT;
