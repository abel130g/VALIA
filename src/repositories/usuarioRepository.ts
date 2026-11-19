// PB-17: gestión de usuarios de una organización.
// Toda función recibe `organizacionId` de la SESIÓN (nunca del cuerpo ni de la URL):
// un usuario de otra organización se trata como inexistente (404).
//
// Jerarquía de roles (decisión de la fase 2, a revisar por el autor y el scrum master):
// un ADMIN_EMPRESA solo puede conceder, quitar o tocar los roles de su sector (PRIVADO):
// ELABORADOR_EMPRESA y ADMIN_EMPRESA. Los roles de la CSS (OPERADOR_CSS, AUDITOR_CSS,
// ADMIN_SEGURIDAD_CSS) quedan fuera de su alcance: no puede asignarlos ni gestionar a un
// usuario que ya los tenga (403). Así nadie se asigna un rol superior ni "sube" a otro.
// Un ADMIN_EMPRESA sí puede nombrar a otro ADMIN_EMPRESA (par), siempre que la
// organización conserve al menos un administrador activo.
import * as bcrypt from "bcryptjs";
import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import { registrarEventoSospechoso } from "./seguridadRepository";

export const ROLES_ASIGNABLES: Record<string, string[]> = {
  ADMIN_EMPRESA: ["ELABORADOR_EMPRESA", "ADMIN_EMPRESA"],
};

const ROL_ADMIN = "ADMIN_EMPRESA";
const COSTO_BCRYPT = 10; // el mismo que usa el login (authService.ts: HASH_FALSO)

export class ErrorUsuarios extends Error {
  constructor(public status: number, public codigo: string, mensaje: string) {
    super(mensaje);
  }
}

export interface Actor {
  usuarioId: string;
  organizacionId: string;
  roles: string[];
  ip?: string;
  userAgent?: string;
}

export interface UsuarioOrganizacion {
  usuarioId: string;
  nombres: string;
  apellidos: string;
  email: string;
  cargo: string | null;
  estado: string;
  roles: string[];
  ultimoAcceso: string | null;
}

/** Roles que el actor puede conceder, tomados de los suyos. */
export function rolesAsignablesPor(rolesActor: string[]): string[] {
  const s = new Set<string>();
  for (const r of rolesActor) (ROLES_ASIGNABLES[r] ?? []).forEach((x) => s.add(x));
  return [...s];
}

type Db = Pick<PoolClient, "query">;

/** Bitácora de seguridad: solo inserción (migración 010). */
async function registrarEvento(
  db: Db,
  tipo: string,
  actor: Actor,
  metadata: Record<string, unknown>
) {
  await db.query(
    `INSERT INTO valia.eventos_sospechosos (tipo, ip, user_agent, usuario_id, organizacion_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [tipo, actor.ip?.slice(0, 45) ?? null, actor.userAgent ?? null, actor.usuarioId,
     actor.organizacionId, JSON.stringify(metadata)]
  );
}

async function enTransaccion<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Serializa los cambios de una misma organización (evita dejarla sin administrador
    // por dos peticiones simultáneas).
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

async function bloquearOrganizacion(c: PoolClient, organizacionId: string) {
  await c.query("SELECT id FROM valia.organizaciones WHERE id = $1 FOR UPDATE", [organizacionId]);
}

interface Miembro {
  usuarioOrganizacionId: string;
  estado: string;
  estadoUsuario: string;
  roles: string[];
}

async function cargarMiembro(c: Db, actor: Actor, usuarioId: string): Promise<Miembro> {
  const organizacionId = actor.organizacionId;
  const r = await c.query(
    `SELECT uo.id, uo.estado, u.estado AS estado_usuario,
            COALESCE(array_agg(ro.codigo) FILTER (WHERE ro.codigo IS NOT NULL), '{}') AS roles
       FROM valia.usuario_organizacion uo
       JOIN valia.usuarios u ON u.id = uo.usuario_id
       LEFT JOIN valia.usuario_organizacion_rol uor ON uor.usuario_organizacion_id = uo.id
       LEFT JOIN valia.roles ro ON ro.id = uor.rol_id
      WHERE uo.organizacion_id = $1 AND uo.usuario_id = $2
      GROUP BY uo.id, u.estado`,
    [organizacionId, usuarioId]
  );
  if (r.rowCount === 0) {
    // Si el usuario existe pero es de otra organización, la respuesta es la misma 404
    // (no se revela) y queda un evento sospechoso (PB-13).
    const existe = await pool.query("SELECT 1 FROM valia.usuarios WHERE id = $1", [usuarioId]);
    if ((existe.rowCount ?? 0) > 0) {
      await registrarEventoSospechoso({
        tipo: "ORGANIZACION_AJENA", ip: actor.ip, userAgent: actor.userAgent,
        usuarioId: actor.usuarioId, organizacionId: actor.organizacionId,
        metadata: { origen: "usuarios", objetivoUsuarioId: usuarioId },
      });
    }
    throw new ErrorUsuarios(404, "USUARIO_NO_ENCONTRADO", "Usuario no encontrado.");
  }
  const f = r.rows[0];
  return {
    usuarioOrganizacionId: f.id,
    estado: f.estado,
    estadoUsuario: f.estado_usuario,
    roles: f.roles,
  };
}

/** 403 si el usuario objetivo tiene algún rol fuera del alcance del actor. */
async function exigirGestionable(c: Db, actor: Actor, objetivo: string, miembro: Miembro) {
  const permitidos = rolesAsignablesPor(actor.roles);
  if (miembro.roles.some((r) => !permitidos.includes(r))) {
    await registrarEventoSospechoso({ tipo: "ESCALADA_DENEGADA", ip: actor.ip, userAgent: actor.userAgent, usuarioId: actor.usuarioId, organizacionId: actor.organizacionId, metadata: {
      objetivoUsuarioId: objetivo, motivo: "usuario con rol superior o ajeno", rolesObjetivo: miembro.roles,
    } });
    throw new ErrorUsuarios(403, "ROL_SUPERIOR", "No puedes gestionar a un usuario con un rol superior al tuyo.");
  }
}

/** Administradores activos de la organización sin contar a `excluirUsuarioId`. */
async function otrosAdministradoresActivos(c: Db, organizacionId: string, excluirUsuarioId: string) {
  const r = await c.query(
    `SELECT COUNT(DISTINCT uo.usuario_id)::int AS n
       FROM valia.usuario_organizacion uo
       JOIN valia.usuarios u ON u.id = uo.usuario_id AND u.estado = 'ACTIVO'
       JOIN valia.usuario_organizacion_rol uor ON uor.usuario_organizacion_id = uo.id
       JOIN valia.roles ro ON ro.id = uor.rol_id AND ro.codigo = $3
      WHERE uo.organizacion_id = $1 AND uo.estado = 'ACTIVA' AND uo.usuario_id <> $2`,
    [organizacionId, excluirUsuarioId, ROL_ADMIN]
  );
  return r.rows[0].n as number;
}

function esAdminActivo(m: Miembro) {
  return m.estado === "ACTIVA" && m.estadoUsuario === "ACTIVO" && m.roles.includes(ROL_ADMIN);
}

async function exigirOtroAdministrador(c: Db, organizacionId: string, usuarioId: string) {
  if ((await otrosAdministradoresActivos(c, organizacionId, usuarioId)) === 0) {
    throw new ErrorUsuarios(
      409, "ULTIMO_ADMINISTRADOR",
      "La organización no puede quedar sin un administrador activo."
    );
  }
}

async function idsDeRoles(c: Db, actor: Actor, objetivo: string | null, roles: string[]) {
  const r = await c.query("SELECT id, codigo FROM valia.roles WHERE codigo = ANY($1)", [roles]);
  if (r.rowCount !== roles.length) {
    throw new ErrorUsuarios(400, "ROL_INVALIDO", "Alguno de los roles no existe.");
  }
  const permitidos = rolesAsignablesPor(actor.roles);
  const fuera = roles.filter((x) => !permitidos.includes(x));
  if (fuera.length > 0) {
    await registrarEventoSospechoso({ tipo: "ESCALADA_DENEGADA", ip: actor.ip, userAgent: actor.userAgent, usuarioId: actor.usuarioId, organizacionId: actor.organizacionId, metadata: {
      objetivoUsuarioId: objetivo, motivo: "rol no asignable", rolesSolicitados: roles,
    } });
    throw new ErrorUsuarios(403, "ROL_NO_ASIGNABLE", "No puedes asignar un rol superior al tuyo o ajeno a tu organización.");
  }
  return r.rows as { id: string; codigo: string }[];
}

export async function listarUsuarios(organizacionId: string): Promise<UsuarioOrganizacion[]> {
  const r = await pool.query(
    `SELECT u.id, u.nombres, u.apellidos, u.email, uo.cargo, uo.estado, u.ultimo_acceso,
            COALESCE(array_agg(ro.codigo ORDER BY ro.codigo) FILTER (WHERE ro.codigo IS NOT NULL), '{}') AS roles
       FROM valia.usuario_organizacion uo
       JOIN valia.usuarios u ON u.id = uo.usuario_id
       LEFT JOIN valia.usuario_organizacion_rol uor ON uor.usuario_organizacion_id = uo.id
       LEFT JOIN valia.roles ro ON ro.id = uor.rol_id
      WHERE uo.organizacion_id = $1
      GROUP BY u.id, uo.id
      ORDER BY u.apellidos, u.nombres`,
    [organizacionId]
  );
  return r.rows.map((f) => ({
    usuarioId: f.id, nombres: f.nombres, apellidos: f.apellidos, email: f.email,
    cargo: f.cargo, estado: f.estado, roles: f.roles, ultimoAcceso: f.ultimo_acceso,
  }));
}

export interface DatosNuevoUsuario {
  nombres: string;
  apellidos: string;
  email: string;
  password: string;
  cargo?: string;
  roles: string[];
}

export async function crearUsuario(actor: Actor, d: DatosNuevoUsuario): Promise<string> {
  // El hash se calcula antes de la transacción: bcrypt es lento y no debe retener el bloqueo.
  const hash = await bcrypt.hash(d.password, COSTO_BCRYPT);
  try {
    return await enTransaccion(async (c) => {
      await bloquearOrganizacion(c, actor.organizacionId);
      const roles = await idsDeRoles(c, actor, null, d.roles);
      const ya = await c.query("SELECT 1 FROM valia.usuarios WHERE LOWER(email) = LOWER($1)", [d.email]);
      if ((ya.rowCount ?? 0) > 0) {
        throw new ErrorUsuarios(409, "EMAIL_EXISTENTE", "Ya existe un usuario con ese correo.");
      }
      const u = await c.query(
        `INSERT INTO valia.usuarios (nombres, apellidos, email, password_hash)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [d.nombres, d.apellidos, d.email, hash]
      );
      const usuarioId: string = u.rows[0].id;
      const uo = await c.query(
        `INSERT INTO valia.usuario_organizacion (usuario_id, organizacion_id, cargo)
         VALUES ($1, $2, $3) RETURNING id`,
        [usuarioId, actor.organizacionId, d.cargo ?? null]
      );
      for (const ro of roles) {
        await c.query(
          "INSERT INTO valia.usuario_organizacion_rol (usuario_organizacion_id, rol_id) VALUES ($1, $2)",
          [uo.rows[0].id, ro.id]
        );
      }
      await registrarEvento(c, "USUARIO_CREADO", actor, { objetivoUsuarioId: usuarioId, roles: d.roles });
      return usuarioId;
    });
  } catch (e: any) {
    if (e?.code === "23505") {
      throw new ErrorUsuarios(409, "EMAIL_EXISTENTE", "Ya existe un usuario con ese correo.");
    }
    throw e;
  }
}

/** Desactivar = cambiar estado (no se borra: la bitácora conserva al usuario). */
export async function cambiarEstadoUsuario(actor: Actor, usuarioId: string, activar: boolean) {
  await enTransaccion(async (c) => {
    await bloquearOrganizacion(c, actor.organizacionId);
    const m = await cargarMiembro(c, actor, usuarioId);
    await exigirGestionable(c, actor, usuarioId, m);
    if (!activar) {
      if (esAdminActivo(m)) await exigirOtroAdministrador(c, actor.organizacionId, usuarioId);
      await c.query("UPDATE valia.usuario_organizacion SET estado = 'INACTIVA' WHERE id = $1", [m.usuarioOrganizacionId]);
      // Su sesión deja de valer ya: obtenerSesion rechaza fecha_revocacion no nula.
      await c.query(
        "UPDATE valia.sesiones SET fecha_revocacion = NOW() WHERE usuario_id = $1 AND fecha_revocacion IS NULL",
        [usuarioId]
      );
      await registrarEvento(c, "USUARIO_DESACTIVADO", actor, { objetivoUsuarioId: usuarioId });
    } else {
      if (m.estadoUsuario !== "ACTIVO") {
        throw new ErrorUsuarios(409, "USUARIO_BLOQUEADO", "El usuario está inactivo en todo el sistema.");
      }
      await c.query("UPDATE valia.usuario_organizacion SET estado = 'ACTIVA' WHERE id = $1", [m.usuarioOrganizacionId]);
      await registrarEvento(c, "USUARIO_ACTIVADO", actor, { objetivoUsuarioId: usuarioId });
    }
  });
}

/** Reemplaza el conjunto de roles del usuario en esta organización. */
export async function asignarRoles(actor: Actor, usuarioId: string, rolesNuevos: string[]) {
  await enTransaccion(async (c) => {
    await bloquearOrganizacion(c, actor.organizacionId);
    const m = await cargarMiembro(c, actor, usuarioId);
    await exigirGestionable(c, actor, usuarioId, m);
    const roles = await idsDeRoles(c, actor, usuarioId, rolesNuevos);
    if (esAdminActivo(m) && !rolesNuevos.includes(ROL_ADMIN)) {
      await exigirOtroAdministrador(c, actor.organizacionId, usuarioId);
    }
    await c.query("DELETE FROM valia.usuario_organizacion_rol WHERE usuario_organizacion_id = $1", [m.usuarioOrganizacionId]);
    for (const ro of roles) {
      await c.query(
        "INSERT INTO valia.usuario_organizacion_rol (usuario_organizacion_id, rol_id) VALUES ($1, $2)",
        [m.usuarioOrganizacionId, ro.id]
      );
    }
    await registrarEvento(c, "ROLES_CAMBIADOS", actor, {
      objetivoUsuarioId: usuarioId, rolesAnteriores: m.roles, rolesNuevos,
    });
  });
}
