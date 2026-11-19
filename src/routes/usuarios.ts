// PB-17: gestión de usuarios por el administrador de la organización.
// Se monta en server.ts detrás de autenticar y requerirRol(...ROLES_USUARIOS).
// La organización sale SIEMPRE de la sesión; nada de lo que envíe el cliente la cambia.
import express from "express";
import { esUuid } from "../service/huella";
import {
  asignarRoles,
  cambiarEstadoUsuario,
  crearUsuario,
  ErrorUsuarios,
  listarUsuarios,
  rolesAsignablesPor,
  type Actor,
} from "../repositories/usuarioRepository";

export const usuariosRouter = express.Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROL_POR_DEFECTO = "ELABORADOR_EMPRESA";

// app.param("id") de server.ts no se hereda en un Router aparte: se repite aquí.
usuariosRouter.param("id", (req, res, next, id) => {
  if (!esUuid(String(id))) {
    return res.status(404).json({ exitoso: false, mensaje: "Usuario no encontrado." });
  }
  next();
});

function actorDe(req: express.Request): Actor {
  const s = req.sesion!;
  return {
    usuarioId: s.usuarioId,
    organizacionId: s.organizacionId,
    roles: s.roles,
    ip: req.ip,
    userAgent: req.get("user-agent"),
  };
}

function responder(res: express.Response, error: unknown, mensaje: string) {
  if (error instanceof ErrorUsuarios) {
    return res.status(error.status).json({ exitoso: false, codigo: error.codigo, mensaje: error.message });
  }
  console.error(`[Usuarios] ${mensaje}`, error);
  return res.status(500).json({ exitoso: false, mensaje });
}

function cadena(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;
}

/** Lista de roles del cuerpo: arreglo no vacío de textos sin repetir; null si no es válida. */
function listaRoles(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 10) return null;
  if (!v.every((r) => typeof r === "string" && /^[A-Z_]{1,50}$/.test(r))) return null;
  return [...new Set(v as string[])];
}

usuariosRouter.get("/", async (req, res) => {
  try {
    const usuarios = await listarUsuarios(req.sesion!.organizacionId);
    res.json({ exitoso: true, total: usuarios.length, usuarios, rolesAsignables: rolesAsignablesPor(req.sesion!.roles) });
  } catch (e) {
    responder(res, e, "No se pudieron consultar los usuarios.");
  }
});

// La contraseña inicial la define el administrador (no hay envío de correo). No se devuelve
// ni se registra. Decisión pendiente del autor: forzar su cambio en el primer acceso.
usuariosRouter.post("/", async (req, res) => {
  try {
    const b = req.body || {};
    const nombres = cadena(b.nombres, 100);
    const apellidos = cadena(b.apellidos, 100);
    const email = cadena(b.email, 255);
    const cargo = b.cargo === undefined ? undefined : cadena(b.cargo, 150);
    const roles = listaRoles(b.roles === undefined ? [ROL_POR_DEFECTO] : b.roles);
    if (!nombres || !apellidos || !email || !EMAIL.test(email) || cargo === null || !roles) {
      return res.status(400).json({ exitoso: false, mensaje: "Nombres, apellidos, correo y roles válidos son obligatorios." });
    }
    if (typeof b.password !== "string" || b.password.length < 10 || b.password.length > 72) {
      return res.status(400).json({ exitoso: false, mensaje: "La contraseña debe tener entre 10 y 72 caracteres." });
    }
    const usuarioId = await crearUsuario(actorDe(req), {
      nombres, apellidos, email, password: b.password, cargo: cargo ?? undefined, roles,
    });
    res.status(201).json({ exitoso: true, usuarioId });
  } catch (e) {
    responder(res, e, "No se pudo crear el usuario.");
  }
});

usuariosRouter.post("/:id/desactivar", async (req, res) => {
  try {
    await cambiarEstadoUsuario(actorDe(req), req.params.id, false);
    res.json({ exitoso: true });
  } catch (e) {
    responder(res, e, "No se pudo desactivar al usuario.");
  }
});

usuariosRouter.post("/:id/activar", async (req, res) => {
  try {
    await cambiarEstadoUsuario(actorDe(req), req.params.id, true);
    res.json({ exitoso: true });
  } catch (e) {
    responder(res, e, "No se pudo activar al usuario.");
  }
});

usuariosRouter.put("/:id/roles", async (req, res) => {
  try {
    const roles = listaRoles(req.body?.roles);
    if (!roles) {
      return res.status(400).json({ exitoso: false, mensaje: "Se requiere un arreglo no vacío de roles." });
    }
    await asignarRoles(actorDe(req), req.params.id, roles);
    res.json({ exitoso: true });
  } catch (e) {
    responder(res, e, "No se pudieron asignar los roles.");
  }
});
