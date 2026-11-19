// PB-13 (Sprint 8, fase 3): límite de intentos de acceso persistente y registro de eventos
// sospechosos. Tablas de la migración 010 (valia.intentos_login y valia.eventos_sospechosos).
import { createHash } from "crypto";
import { pool } from "../db/pool";

export const MAX_INTENTOS = 5;
export const VENTANA_SEGUNDOS = 15 * 60;

/** Clave del contador: SHA-256 de `ip|correo normalizado` (no se guarda el correo en claro). */
export function claveIntentos(ip: string, email: string): string {
  return createHash("sha256")
    .update(`${ip}|${email.trim().toLowerCase()}`)
    .digest("hex");
}

export interface EstadoIntentos {
  contador: number;
  bloqueado: boolean;
  bloqueadoHasta: Date | null;
}

/** ¿Está bloqueada la clave ahora mismo? Un bloqueo vencido cuenta como libre. */
export async function consultarBloqueo(clave: string): Promise<boolean> {
  const r = await pool.query(
    `SELECT 1 FROM valia.intentos_login
      WHERE clave = $1 AND bloqueado_hasta IS NOT NULL AND bloqueado_hasta > NOW()`,
    [clave]
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Suma un intento fallido de forma atómica (INSERT ... ON CONFLICT, sin leer y luego escribir).
 * Si la ventana ya venció, el contador reinicia en 1. Al llegar a MAX_INTENTOS el bloqueo dura
 * hasta el final de la ventana (misma política que tenía el contador en memoria).
 */
export async function registrarIntentoFallido(clave: string): Promise<EstadoIntentos> {
  const r = await pool.query(
    `INSERT INTO valia.intentos_login (clave, contador, inicio_ventana, bloqueado_hasta, actualizado)
     VALUES ($1, 1, NOW(), NULL, NOW())
     ON CONFLICT (clave) DO UPDATE SET
       contador = CASE
         WHEN valia.intentos_login.inicio_ventana + make_interval(secs => $2) <= NOW() THEN 1
         ELSE valia.intentos_login.contador + 1 END,
       inicio_ventana = CASE
         WHEN valia.intentos_login.inicio_ventana + make_interval(secs => $2) <= NOW() THEN NOW()
         ELSE valia.intentos_login.inicio_ventana END,
       bloqueado_hasta = CASE
         WHEN valia.intentos_login.inicio_ventana + make_interval(secs => $2) <= NOW() THEN NULL
         WHEN valia.intentos_login.contador + 1 >= $3
           THEN valia.intentos_login.inicio_ventana + make_interval(secs => $2)
         ELSE valia.intentos_login.bloqueado_hasta END,
       actualizado = NOW()
     RETURNING contador, bloqueado_hasta,
               (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > NOW()) AS bloqueado`,
    [clave, VENTANA_SEGUNDOS, MAX_INTENTOS]
  );
  const f = r.rows[0];
  return { contador: f.contador, bloqueado: f.bloqueado, bloqueadoHasta: f.bloqueado_hasta };
}

/** Un acceso correcto borra el contador de esa clave. */
export async function limpiarIntentos(clave: string): Promise<void> {
  await pool.query("DELETE FROM valia.intentos_login WHERE clave = $1", [clave]);
}

/** Mantenimiento: borra contadores sin actividad desde hace más de `dias` días. */
export async function purgarIntentosAntiguos(dias = 7): Promise<number> {
  const r = await pool.query(
    "DELETE FROM valia.intentos_login WHERE actualizado < NOW() - make_interval(days => $1)",
    [dias]
  );
  return r.rowCount ?? 0;
}

export interface EventoSospechoso {
  tipo: string;
  ip?: string | null;
  userAgent?: string | null;
  usuarioId?: string | null;
  organizacionId?: string | null;
  /** Nunca contraseñas ni tokens: solo datos para investigar (motivos, ids, contadores). */
  metadata?: Record<string, unknown>;
}

/**
 * Registra un evento sospechoso. NUNCA lanza: un fallo aquí no debe tumbar la petición
 * (se captura y se deja en el log del servidor). Devuelve si se pudo guardar.
 */
export async function registrarEventoSospechoso(e: EventoSospechoso): Promise<boolean> {
  try {
    await pool.query(
      `INSERT INTO valia.eventos_sospechosos (tipo, ip, user_agent, usuario_id, organizacion_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        e.tipo.slice(0, 60),
        e.ip ? e.ip.slice(0, 45) : null,
        e.userAgent ?? null,
        e.usuarioId ?? null,
        e.organizacionId ?? null,
        JSON.stringify(e.metadata ?? {}),
      ]
    );
    return true;
  } catch (error) {
    console.error(`[Seguridad] No se pudo registrar el evento ${e.tipo}:`, error);
    return false;
  }
}

/** ¿La planilla existe en una organización distinta de la dada? (acceso a organización ajena). */
export async function planillaDeOtraOrganizacion(
  planillaId: string,
  organizacionId: string
): Promise<boolean> {
  try {
    const r = await pool.query(
      "SELECT 1 FROM valia.planillas WHERE id = $1 AND organizacion_id <> $2",
      [planillaId, organizacionId]
    );
    return (r.rowCount ?? 0) > 0;
  } catch (error) {
    console.error("[Seguridad] No se pudo comprobar la organización de la planilla:", error);
    return false;
  }
}

export type MotivoTokenRechazado = "DESCONOCIDO" | "REVOCADO" | "EXPIRADO";

/** Por qué un token (ya hasheado) no abre sesión; null si la sesión existe y está vigente. */
export async function clasificarTokenRechazado(
  tokenHash: string
): Promise<{ motivo: MotivoTokenRechazado | null; usuarioId: string | null }> {
  try {
    const r = await pool.query(
      `SELECT usuario_id, fecha_revocacion IS NOT NULL AS revocada, fecha_expiracion <= NOW() AS expirada
         FROM valia.sesiones WHERE refresh_token_hash = $1`,
      [tokenHash]
    );
    if ((r.rowCount ?? 0) === 0) return { motivo: "DESCONOCIDO", usuarioId: null };
    const f = r.rows[0];
    if (f.revocada) return { motivo: "REVOCADO", usuarioId: f.usuario_id };
    if (f.expirada) return { motivo: "EXPIRADO", usuarioId: f.usuario_id };
    return { motivo: null, usuarioId: f.usuario_id };
  } catch (error) {
    console.error("[Seguridad] No se pudo clasificar el token rechazado:", error);
    return { motivo: null, usuarioId: null };
  }
}
