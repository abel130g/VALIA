// PB-11: rutas del auditor de la CSS. Solo GET.
// Se montan en server.ts detrás de autenticar y requerirRol(...ROLES_AUDITORIA):
// aquí ya hay sesión y el rol es AUDITOR_CSS. No se declara ningún POST, PATCH,
// PUT ni DELETE (lo comprueba src/tests/auditoria.test.ts).
// No se registran las consultas del auditor en la bitácora: queda para S9
// (Preguntas_Scrum_Master, 35).
import express from "express";
import { esUuid } from "../service/huella";
import { verificarIntegridadPlanilla } from "../service/integridadService";
import {
  CODIGOS_POR_ESTADO,
  ESTADOS_INTEGRIDAD,
  existePlanilla,
  listarEventosAuditoria,
  listarEventosPlanillaAuditoria,
  listarOrganizacionesAuditoria,
  listarPlanillasAuditoria,
  obtenerPlanillaAuditoria,
} from "../repositories/auditoriaRepository";

export const auditoriaRouter = express.Router();

const LIMITE_EVENTOS = 200;
const LIMITE_EVENTOS_MAX = 1000;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// app.param("id") de server.ts NO se hereda en un Router aparte:
// cada router tiene sus propios parámetros, así que la validación se repite aquí.
auditoriaRouter.param("id", (req, res, next, id) => {
  if (!esUuid(String(id))) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }
  next();
});

class FiltroInvalido extends Error {}

/**
 * Lee un filtro opcional de la query. En Express 5 un parámetro repetido
 * (?estado=a&estado=b) llega como arreglo: se rechaza en vez de adivinar.
 */
function texto(req: express.Request, nombre: string): string | undefined {
  const v = req.query[nombre];
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string" || v.length > 100) {
    throw new FiltroInvalido(`El filtro ${nombre} no es válido.`);
  }
  return v;
}

function fecha(req: express.Request, nombre: string): string | undefined {
  const v = texto(req, nombre);
  if (v === undefined) return undefined;
  // Date normaliza fechas imposibles (2026-02-31 → 2026-03-03): se compara la vuelta.
  if (!FECHA.test(v) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw new FiltroInvalido(`El filtro ${nombre} debe ser una fecha AAAA-MM-DD.`);
  }
  return v;
}

function organizacion(req: express.Request): string | undefined {
  const v = texto(req, "organizacionId");
  if (v !== undefined && !esUuid(v)) {
    throw new FiltroInvalido("El filtro organizacionId no es válido.");
  }
  return v;
}

function rangoFechas(req: express.Request) {
  const desde = fecha(req, "desde");
  const hasta = fecha(req, "hasta");
  if (desde && hasta && desde > hasta) {
    throw new FiltroInvalido("El filtro desde no puede ser posterior a hasta.");
  }
  return { desde, hasta };
}

/** Respuesta común: 400 para filtros inválidos, 500 (sin detalle) para lo demás. */
function responderFallo(res: express.Response, error: unknown, mensaje: string) {
  if (error instanceof FiltroInvalido) {
    return res.status(400).json({ exitoso: false, mensaje: error.message });
  }
  console.error(`[Auditoría] ${mensaje}`, error);
  return res.status(500).json({ exitoso: false, mensaje });
}

auditoriaRouter.get("/organizaciones", async (req, res) => {
  try {
    const organizaciones = await listarOrganizacionesAuditoria();
    res.json({ exitoso: true, organizaciones });
  } catch (error) {
    responderFallo(res, error, "No se pudieron consultar las organizaciones.");
  }
});

// Listado transversal. Lee el último estado de integridad guardado (no reverifica).
// Filtros: organizacionId, estado (pendiente|corregida|rechazada|completada),
// integridad (VERIFICADA|ALTERADA|SIN_VERIFICAR), desde y hasta (AAAA-MM-DD, días de Panamá, incluidos).
auditoriaRouter.get("/planillas", async (req, res) => {
  try {
    const estado = texto(req, "estado")?.toLowerCase();
    if (estado !== undefined && !(estado in CODIGOS_POR_ESTADO)) {
      throw new FiltroInvalido("El filtro estado no es válido.");
    }
    const integridad = texto(req, "integridad")?.toUpperCase();
    if (integridad !== undefined && !ESTADOS_INTEGRIDAD.includes(integridad)) {
      throw new FiltroInvalido("El filtro integridad no es válido.");
    }
    const planillas = await listarPlanillasAuditoria({
      organizacionId: organizacion(req),
      estado,
      integridad,
      ...rangoFechas(req),
    });
    res.json({ exitoso: true, total: planillas.length, planillas });
  } catch (error) {
    responderFallo(res, error, "No se pudieron consultar las planillas.");
  }
});

// Bitácora de una planilla. No exige que la planilla exista: los eventos de una
// planilla borrada se conservan (migración 009) y el auditor debe poder verlos.
auditoriaRouter.get("/planillas/:id/eventos", async (req, res) => {
  try {
    const eventos = await listarEventosPlanillaAuditoria(req.params.id);
    if (eventos.length === 0 && !(await existePlanilla(req.params.id))) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }
    res.json({ exitoso: true, planillaExiste: eventos[0]?.planilla_existe ?? true, eventos });
  } catch (error) {
    responderFallo(res, error, "No se pudo consultar la trazabilidad.");
  }
});

// Detalle con errores de procesamiento. Es la única consulta que reverifica la
// integridad (actor SISTEMA): si el estado cambia, integridadService lo registra.
auditoriaRouter.get("/planillas/:id", async (req, res) => {
  try {
    const planilla = await obtenerPlanillaAuditoria(req.params.id);
    if (!planilla) return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });

    let integridad = null;
    try {
      integridad = await verificarIntegridadPlanilla(planilla.id, planilla.organizacionId);
    } catch (e) {
      console.error("[Auditoría] No se pudo verificar la integridad:", e);
    }
    res.json({ exitoso: true, planilla: { ...planilla, integridad } });
  } catch (error) {
    responderFallo(res, error, "No se pudo consultar la planilla.");
  }
});

// Bitácora transversal, incluidos los eventos de planillas borradas.
// Filtros: organizacionId, tipoEvento, desde, hasta y limite (por defecto 200, máximo 1000).
auditoriaRouter.get("/eventos", async (req, res) => {
  try {
    const limiteTexto = texto(req, "limite");
    const limite = limiteTexto === undefined ? LIMITE_EVENTOS : Number(limiteTexto);
    if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_EVENTOS_MAX) {
      throw new FiltroInvalido(`El filtro limite debe ser un entero entre 1 y ${LIMITE_EVENTOS_MAX}.`);
    }
    const tipoEvento = texto(req, "tipoEvento")?.toUpperCase();
    if (tipoEvento !== undefined && !/^[A-Z0-9_]+$/.test(tipoEvento)) {
      throw new FiltroInvalido("El filtro tipoEvento no es válido.");
    }
    const eventos = await listarEventosAuditoria({
      organizacionId: organizacion(req),
      tipoEvento,
      ...rangoFechas(req),
      limite,
    });
    res.json({ exitoso: true, total: eventos.length, eventos });
  } catch (error) {
    responderFallo(res, error, "No se pudo consultar la bitácora.");
  }
});
