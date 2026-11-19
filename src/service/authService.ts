import { createHash, randomBytes } from "crypto";
import * as bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../db/pool";

export interface SesionUsuario {
  usuarioId: string;
  nombre: string;
  email: string;
  usuarioOrganizacionId: string;
  organizacionId: string;
  organizacion: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      sesion?: SesionUsuario;
    }
  }
}

const COOKIE = "valia_sid";
const DURACION_HORAS = 8;

const HASH_FALSO = bcrypt.hashSync("relleno-no-existe", 10);

export const ROLES_PLANILLAS = ["ELABORADOR_EMPRESA", "ADMIN_EMPRESA"];

// PB-11: consulta transversal y de solo lectura (rutas GET de /api/auditoria).
// No se mezcla con ROLES_PLANILLAS: el auditor no debe llegar a rutas que escriben.
export const ROLES_AUDITORIA = ["AUDITOR_CSS"];

// PB-17: gestión de usuarios de la propia organización (router /api/usuarios).
export const ROLES_USUARIOS = ["ADMIN_EMPRESA"];

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60 * 1000;
const fallos = new Map<string, { n: number; hasta: number }>();

export function estaBloqueado(clave: string): boolean {
  const f = fallos.get(clave);
  if (!f) return false;
  if (Date.now() > f.hasta) {
    fallos.delete(clave);
    return false;
  }
  return f.n >= MAX_INTENTOS;
}

export function registrarFallo(clave: string): void {
  const f = fallos.get(clave);
  if (!f || Date.now() > f.hasta) {
    fallos.set(clave, { n: 1, hasta: Date.now() + VENTANA_MS });
  } else {
    f.n += 1;
  }
}

export function limpiarFallos(clave: string): void {
  fallos.delete(clave);
}

export async function iniciarSesion(
  email: string,
  password: string,
  ip: string,
  userAgent: string
): Promise<string | null> {
  const u = await pool.query(
    `SELECT id, password_hash FROM valia.usuarios
      WHERE LOWER(email) = LOWER($1) AND estado = 'ACTIVO'`,
    [email]
  );
  const existe = (u.rowCount ?? 0) > 0;
  const ok = await bcrypt.compare(
    password,
    existe ? u.rows[0].password_hash : HASH_FALSO
  );
  if (!existe || !ok) return null;

  const usuarioId: string = u.rows[0].id;

  const org = await pool.query(
    `SELECT 1
       FROM valia.usuario_organizacion uo
       JOIN valia.organizaciones o ON o.id = uo.organizacion_id
      WHERE uo.usuario_id = $1 AND uo.estado = 'ACTIVA' AND o.estado = 'ACTIVA'
      LIMIT 1`,
    [usuarioId]
  );
  if ((org.rowCount ?? 0) === 0) return null;

  const token = randomBytes(32).toString("hex");
  await pool.query(
    `INSERT INTO valia.sesiones
       (usuario_id, refresh_token_hash, ip, user_agent, fecha_expiracion)
     VALUES ($1, $2, $3, $4, NOW() + ($5 || ' hours')::interval)`,
    [usuarioId, hashToken(token), ip.slice(0, 45), userAgent, String(DURACION_HORAS)]
  );
  await pool.query(
    "UPDATE valia.usuarios SET ultimo_acceso = NOW() WHERE id = $1",
    [usuarioId]
  );

  return token;
}

export async function obtenerSesion(token: string): Promise<SesionUsuario | null> {
  const r = await pool.query(
    `SELECT u.id AS usuario_id, u.nombres, u.apellidos, u.email,
            uo.id AS usuario_organizacion_id, uo.organizacion_id, o.razon_social
       FROM valia.sesiones s
       JOIN valia.usuarios u ON u.id = s.usuario_id AND u.estado = 'ACTIVO'
       JOIN valia.usuario_organizacion uo ON uo.usuario_id = u.id AND uo.estado = 'ACTIVA'
       JOIN valia.organizaciones o ON o.id = uo.organizacion_id AND o.estado = 'ACTIVA'
      WHERE s.refresh_token_hash = $1
        AND s.fecha_revocacion IS NULL
        AND s.fecha_expiracion > NOW()
      ORDER BY (uo.organizacion_id = s.organizacion_activa_id) DESC NULLS LAST, uo.fecha_inicio
      LIMIT 1`,
    [hashToken(token)]
  );
  if ((r.rowCount ?? 0) === 0) return null;
  const f = r.rows[0];

  const roles = await pool.query(
    `SELECT ro.codigo
       FROM valia.usuario_organizacion_rol uor
       JOIN valia.roles ro ON ro.id = uor.rol_id
      WHERE uor.usuario_organizacion_id = $1`,
    [f.usuario_organizacion_id]
  );

  return {
    usuarioId: f.usuario_id,
    nombre: `${f.nombres} ${f.apellidos}`.trim(),
    email: f.email,
    usuarioOrganizacionId: f.usuario_organizacion_id,
    organizacionId: f.organizacion_id,
    organizacion: f.razon_social,
    roles: roles.rows.map((x) => x.codigo),
  };
}

export interface OrganizacionDisponible {
  id: string;
  nombre: string;
}

/** Organizaciones donde el usuario está activo (y la organización también). */
export async function listarOrganizacionesDisponibles(usuarioId: string): Promise<OrganizacionDisponible[]> {
  const r = await pool.query(
    `SELECT o.id, o.razon_social
       FROM valia.usuario_organizacion uo
       JOIN valia.organizaciones o ON o.id = uo.organizacion_id AND o.estado = 'ACTIVA'
      WHERE uo.usuario_id = $1 AND uo.estado = 'ACTIVA'
      ORDER BY uo.fecha_inicio`,
    [usuarioId]
  );
  return r.rows.map((f) => ({ id: f.id, nombre: f.razon_social }));
}

/**
 * PB-17: fija la organización activa de la sesión. Devuelve false si el usuario no
 * pertenece (activo) a esa organización; entonces no se cambia nada.
 */
export async function cambiarOrganizacionActiva(
  token: string,
  usuarioId: string,
  organizacionId: string
): Promise<boolean> {
  const disponibles = await listarOrganizacionesDisponibles(usuarioId);
  if (!disponibles.some((o) => o.id === organizacionId)) return false;
  const r = await pool.query(
    `UPDATE valia.sesiones SET organizacion_activa_id = $1
      WHERE refresh_token_hash = $2 AND fecha_revocacion IS NULL`,
    [organizacionId, hashToken(token)]
  );
  return (r.rowCount ?? 0) > 0;
}

export async function cerrarSesion(token: string): Promise<void> {
  await pool.query(
    `UPDATE valia.sesiones SET fecha_revocacion = NOW()
      WHERE refresh_token_hash = $1 AND fecha_revocacion IS NULL`,
    [hashToken(token)]
  );
}

export function leerToken(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const parte of raw.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === COOKIE) return v.join("=") || null;
  }
  return null;
}

export function ponerCookie(res: Response, token: string): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DURACION_HORAS * 3600}${secure}`
  );
}

export function borrarCookie(res: Response): void {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
  );
}

export async function autenticar(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const token = leerToken(req);
    const sesion = token ? await obtenerSesion(token) : null;
    if (!sesion) {
      return res
        .status(401)
        .json({ exitoso: false, mensaje: "Sesión no válida o expirada." });
    }
    req.sesion = sesion;
    next();
  } catch (e) {
    next(e);
  }
}

export function requerirRol(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.sesion || !req.sesion.roles.some((r) => roles.includes(r))) {
      return res
        .status(403)
        .json({ exitoso: false, mensaje: "No tienes permiso para esta acción." });
    }
    next();
  };
}