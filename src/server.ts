import { esUuid } from "./service/huella";
import express from "express";
import multer from "multer";
import { randomUUID } from "crypto";

import { procesarArchivo, problemasDePlanilla } from "./service/planillaService";
import { ErrorProcesamiento } from "./service/errores";
import { ErrorGemini } from "./service/geminiMapper";
import { verificarPlanilla } from "./service/calculosCSS";

import {
  autenticar,
  requerirRol,
  ROLES_PLANILLAS,
  ROLES_AUDITORIA,
  ROLES_USUARIOS,
  listarOrganizacionesDisponibles,
  cambiarOrganizacionActiva,
  iniciarSesion,
  obtenerSesion,
  cerrarSesion,
  leerToken,
  ponerCookie,
  borrarCookie,
  claveIntentos,
  estaBloqueado,
  registrarFallo,
  limpiarFallos,
} from "./service/authService";

import {
  numero,
  canonizarTipoDocumento,
  validarEmpleados,
  EmpleadoNormalizado,
  EmpleadoSIPE,
  EmpleadoValidado,
  ErrorValidacion
} from "./service/normalizador";

import { generarExcelSIPE } from "./service/generarexcel";
import { pool } from "./db/pool";
import type { PlanillaGuardada } from "./service/almacen";
import {
  guardarPlanillaProcesada,
  sincronizarEstado,
  eliminarPlanillaPersistida,
} from "./repositories/persistenciaplanilla";
import { bloquearSiAlterada } from "./service/integridadService";
import {
  listarPlanillasApp,
  buscarPlanillaReemplazable,
  obtenerPlanillaApp,
  guardarMetadatosPlanillaApp,
  actualizarRegistrosValidadosApp,
  actualizarResultadoPlanillaApp,
} from "./repositories/planillaAppRepository";
import { guardarEvento, listarEventos, type DatosActor } from "./repositories/eventoRepository";
import { planillaDeOtraOrganizacion, registrarEventoSospechoso } from "./repositories/seguridadRepository";
import { auditoriaRouter } from "./routes/auditoria";
import { usuariosRouter } from "./routes/usuarios";
import { cabecerasSeguridad } from "./service/cabecerasSeguridad";
import { iniciarMantenimiento } from "./service/mantenimiento";

const app = express();
app.disable("x-powered-by");
app.use(cabecerasSeguridad); // PB-13: antes de todo, también en el estático y en los errores

/** Quién hace la acción y desde dónde: va en todo evento de una acción de usuario. */
function datosActor(req: express.Request): DatosActor {
  return {
    ip: req.ip,
    userAgent: req.get("user-agent"),
    rolSnapshot: req.sesion!.roles.join(","),
  };
}

/**
 * 404 de planilla. Si el id existe pero en OTRA organización, la respuesta es la misma
 * (no se revela nada) y se deja un evento sospechoso (PB-13).
 */
async function planillaNoEncontrada(req: express.Request, res: express.Response) {
  const id = String(req.params.id);
  if (await planillaDeOtraOrganizacion(id, req.sesion!.organizacionId)) {
    await registrarEventoSospechoso({
      tipo: "ORGANIZACION_AJENA",
      ip: req.ip,
      userAgent: req.get("user-agent"),
      usuarioId: req.sesion!.usuarioId,
      organizacionId: req.sesion!.organizacionId,
      metadata: { origen: "planilla", planillaId: id, ruta: `${req.method} ${req.route?.path ?? req.path}` },
    });
  }
  return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
}

/** Datos del actor que se guardan en el evento de borrado. */
function datosDeBorrado(req: express.Request) {
  return {
    usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
    ...datosActor(req),
  };
}

function responderPlanillaCompletada(res: express.Response) {
  return res.status(409).json({
    exitoso: false,
    codigo: "PLANILLA_COMPLETADA",
    mensaje: "No se puede eliminar una planilla completada: ya se generó su archivo para SIPE.",
  });
}

app.use(express.json());
app.use(express.static("public"));

function responderError(res: express.Response, error: unknown) {
  if (error instanceof ErrorProcesamiento) {
    return res.status(error.httpStatus).json({
      exitoso: false,
      codigo: error.codigo,
      mensaje: error.message,
      ...(error.codigo === "NO_ES_PLANILLA" ? { errores: error.detalles } : {})
    });
  }
  if (error instanceof ErrorGemini) {
    console.error(`[Gemini] ${error.codigo}: ${error.detalleInterno ?? error.message}`);
    if (error.reintentable) res.setHeader("Retry-After", "60");
    return res.status(error.httpStatus).json({
      exitoso: false,
      codigo: error.codigo,
      mensaje: error.message
    });
  }
  console.error("Error procesando planilla:", error);
  return res.status(500).json({
    exitoso: false,
    codigo: "ERROR_INTERNO",
    mensaje: "Error interno procesando el archivo."
  });
}

function recalcularCSS(planilla: PlanillaGuardada) {
  // PB-19: la tasa patronal sale del período del documento. Las planillas
  // anteriores no guardan `periodoDetectado`: se usa su `periodo` (y como
  // tampoco traen cuota patronal declarada, esa queda "No verificable").
  const periodoTasa =
    planilla.periodoDetectado !== undefined ? planilla.periodoDetectado : planilla.periodo;
  const resumen = verificarPlanilla(
    planilla.empleados,
    planilla.declarados ?? [],
    planilla.filas,
    periodoTasa
  );
  planilla.verificacionCSS = resumen.verificaciones;
  planilla.totalAnomalias = resumen.totalAnomalias;
  return resumen;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const tiposPermitidos = [
      "text/csv", "text/plain", "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/pdf"
    ];
    if (tiposPermitidos.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Formato de archivo no permitido."));
  }
});

app.get("/test", (req, res) => res.json({ exitoso: true, mensaje: "API funcionando correctamente" }));
app.get("/api/health/db", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ exitoso: true, database: "connected" });
  } catch (error) {
    res.status(503).json({ exitoso: false, database: "unavailable" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email || !password || email.length > 255 || password.length > 128) {
      return res.status(400).json({ exitoso: false, mensaje: "Correo y contraseña son obligatorios." });
    }
    const clave = claveIntentos(req.ip ?? "", email);
    if (await estaBloqueado(clave)) return res.status(429).json({ exitoso: false, mensaje: "Demasiados intentos." });

    const token = await iniciarSesion(email, password, req.ip ?? "", req.headers["user-agent"] ?? "");
    if (!token) {
      await registrarFallo(clave, { ip: req.ip, userAgent: req.get("user-agent") });
      return res.status(401).json({ exitoso: false, mensaje: "Correo o contraseña incorrectos." });
    }
    await limpiarFallos(clave);
    ponerCookie(res, token);
    const s = await obtenerSesion(token);
    res.json({ exitoso: true, usuario: s && { nombre: s.nombre, email: s.email, organizacion: s.organizacion, roles: s.roles } });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "Error interno." });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  try {
    const token = leerToken(req);
    if (token) await cerrarSesion(token);
  } catch (error) { console.error("Error en logout:", error); }
  borrarCookie(res);
  res.json({ exitoso: true });
});

app.get("/api/auth/me", autenticar, async (req, res) => {
  try {
    const s = req.sesion!;
    res.json({
      exitoso: true,
      usuario: { nombre: s.nombre, email: s.email, organizacion: s.organizacion, roles: s.roles },
      organizacionActiva: { id: s.organizacionId, nombre: s.organizacion },
      organizacionesDisponibles: await listarOrganizacionesDisponibles(s.usuarioId),
    });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "Error interno." });
  }
});

// PB-17: la organización activa vive en la sesión. Solo se acepta una donde el usuario
// está activo; una ajena responde 403 y no cambia nada.
app.post("/api/auth/organizacion-activa", autenticar, async (req, res) => {
  try {
    const id = req.body?.organizacionId;
    if (typeof id !== "string" || !esUuid(id)) {
      return res.status(400).json({ exitoso: false, mensaje: "organizacionId no es válido." });
    }
    const ok = await cambiarOrganizacionActiva(leerToken(req)!, req.sesion!.usuarioId, id);
    if (!ok) {
      await registrarEventoSospechoso({
        tipo: "ORGANIZACION_AJENA",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        usuarioId: req.sesion!.usuarioId,
        organizacionId: req.sesion!.organizacionId,
        metadata: { origen: "organizacion-activa", organizacionSolicitada: id },
      });
      return res.status(403).json({ exitoso: false, mensaje: "No perteneces a esa organización." });
    }
    const s = await obtenerSesion(leerToken(req)!);
    res.json({
      exitoso: true,
      usuario: s && { nombre: s.nombre, email: s.email, organizacion: s.organizacion, roles: s.roles },
      organizacionActiva: s && { id: s.organizacionId, nombre: s.organizacion },
    });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "Error interno." });
  }
});

// PB-17: gestión de usuarios de la organización de la sesión (routes/usuarios.ts).
app.use("/api/usuarios", autenticar, requerirRol(...ROLES_USUARIOS), usuariosRouter);

// PB-11: consultas de solo lectura del auditor de la CSS (rutas GET en routes/auditoria.ts).
app.use("/api/auditoria", autenticar, requerirRol(...ROLES_AUDITORIA), auditoriaRouter);

app.use("/api/planillas", autenticar, requerirRol(...ROLES_PLANILLAS));

app.param("id", (req, res, next, id) => {
  if (!esUuid(String(id))) return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  next();
});

app.post("/api/planillas", (req, res) => {
  upload.single("archivo")(req, res, async (err) => {
    if (err) return res.status(400).json({ exitoso: false, mensaje: err.message });
    if (!req.file) return res.status(400).json({ exitoso: false, mensaje: "No se recibió ningún archivo." });

    try {
      const estandar = await procesarArchivo(req.file.buffer, req.file.originalname);
      const validados = validarEmpleados(estandar.empleados);
      const todosLosErrores = validados.flatMap((v) => v.errores);
      const empleados = validados.map((v) => v.empleado);
      const filas = validados.map((v) => v.fila);
      const resumenCSS = verificarPlanilla(empleados, estandar.declarados, filas, estandar.periodoDetectado);
      // PB-19 / HU-02: problemas de la planilla entera (hoy, el período faltante en un PDF).
      // Se reportan pero NO bloquean la descarga: no hay aún pantalla ni ruta para
      // corregir el período (pregunta abierta al SM). Por eso no suman a totalProblemas.
      const problemasPlanilla = problemasDePlanilla(estandar);

      const totalProblemas = todosLosErrores.length + resumenCSS.totalAnomalias;
      const id = randomUUID();

      // Reemplazo: mismo archivo, misma organización y aún no completada.
      // El borrado de la anterior va dentro de la transacción del guardado
      // (guardarPlanillaProcesada); si la anterior no se puede borrar
      // (p. ej. integridad ALTERADA), se conserva y la nueva entra como carga normal.
      const duplicadaId = await buscarPlanillaReemplazable(
        req.sesion!.organizacionId,
        req.file.originalname
      );

      const planilla: PlanillaGuardada = {
        id,
        organizacionId: req.sesion!.organizacionId,
        usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
        nombreEmpresa: estandar.nombreEmpresa,
        periodo: estandar.periodo,
        periodoDetectado: estandar.periodoDetectado,
        problemasPlanilla,
        nombreArchivo: req.file.originalname,
        fechaCarga: new Date().toISOString(),
        estado: totalProblemas === 0 ? "completada" : "pendiente",
        totalEmpleados: empleados.length,
        totalErrores: todosLosErrores.length,
        empleados, filas, errores: todosLosErrores,
        formato: estandar.formato,
        declarados: estandar.declarados,
        verificacionCSS: resumenCSS.verificaciones,
        totalAnomalias: resumenCSS.totalAnomalias,
        camposInferidos: estandar.camposInferidos
      };

      const guardada = await guardarPlanillaProcesada({
        idAlmacen: id,
        organizacionId: req.sesion!.organizacionId,
        usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
        empleados: validados,
        nombreArchivo: req.file.originalname,
        buffer: req.file.buffer,
        periodo: estandar.periodo,
        snapshot: planilla,
        reemplaza: duplicadaId
          ? { planillaId: duplicadaId, datos: datosDeBorrado(req) }
          : undefined,
        actor: datosActor(req),
      });

      // Solo se informa el reemplazo si de verdad se hizo (una anterior ALTERADA se conserva).
      const reemplazoDe = guardada.reemplazada && duplicadaId ? duplicadaId : null;

      // El evento de carga (PLANILLA_CARGADA o PLANILLA_REEMPLAZADA) ya se escribió
      // dentro de la transacción del guardado: aquí no se escribe otro.

      if (totalProblemas === 0) {
        const bufferExcel = generarExcelSIPE(empleados, resumenCSS.verificaciones);

        // Sin problemas, la carga entrega el Excel al momento: eso es la primera descarga.
        // Se registra después de generar el Excel, para no anotar una descarga que falló.
        await guardarEvento({
          planillaId: id,
          usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
          organizacionId: req.sesion!.organizacionId,
          tipoEvento: "ARCHIVO_DESCARGADO",
          descripcion: "Se generó y descargó el Excel final SIPE.",
          metadata: { origen: "carga_inicial" },
          ...datosActor(req),
        });
        const nombreSeguro = req.file.originalname.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_");
        
        res.setHeader("Content-Disposition", `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("X-Planilla-Id", id);
        res.setHeader("X-Empleados", String(empleados.length));
        res.setHeader("X-Advertencias", String(0));
        res.setHeader("X-Anomalias", String(0));
        res.setHeader("X-Campos-Inferidos", String(estandar.camposInferidos.length));
        res.setHeader("X-Problemas-Planilla", String(problemasPlanilla.length));
        if (reemplazoDe) res.setHeader("X-Planilla-Reemplazada", reemplazoDe);
        res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Planilla-Id, X-Empleados, X-Advertencias, X-Anomalias, X-Campos-Inferidos, X-Problemas-Planilla, X-Planilla-Reemplazada");

        return res.status(200).send(bufferExcel);
      }

      return res.status(422).json({
        exitoso: false, requiereRevision: true, id,
        mensaje: `La planilla tiene ${totalProblemas} problemas que deben revisarse.`,
        totalEmpleados: empleados.length, 
        totalErrores: todosLosErrores.length,
        totalAnomalias: resumenCSS.totalAnomalias,
        totalCamposInferidos: estandar.camposInferidos.length,
        problemasPlanilla,
        reemplazoDe
      });
    } catch (error) {
      return responderError(res, error);
    }
  });
});

app.get("/api/planillas", async (req, res) => {
  try {
    const planillas = await listarPlanillasApp(req.sesion!.organizacionId);
    res.json({ exitoso: true, planillas });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "Error listando planillas." });
  }
});

app.get("/api/planillas/:id/eventos", async (req, res) => {
  try {
    const planilla = await obtenerPlanillaApp(req.params.id, req.sesion!.organizacionId);
    if (!planilla) return planillaNoEncontrada(req, res);

    const eventos = await listarEventos(req.params.id, req.sesion!.organizacionId);
    res.json({ exitoso: true, eventos });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "No se pudo consultar la trazabilidad." });
  }
});

app.get("/api/planillas/:id", async (req, res) => {
  try {
    const planilla = await obtenerPlanillaApp(req.params.id, req.sesion!.organizacionId);
    if (!planilla) return planillaNoEncontrada(req, res);
    res.json({ exitoso: true, planilla });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "No se pudo consultar la planilla." });
  }
});

app.patch("/api/planillas/:id/empleados/:indice", express.json(), bloquearSiAlterada("editar la planilla"), async (req, res) => {
  try {
    const id = req.params.id;
    const indice = Number(req.params.indice);
    const { campo, valor } = req.body || {};

    if (!campo) return res.status(400).json({ exitoso: false, mensaje: "Falta el campo a actualizar." });

    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);
    if (!planilla) return planillaNoEncontrada(req, res);

    if (planilla.estado === "completada") {
      return res.status(400).json({ exitoso: false, mensaje: "Esta planilla ya fue completada y descargada. No se puede editar." });
    }

    if (!Number.isInteger(indice) || indice < 0 || indice >= planilla.empleados.length) {
      return res.status(400).json({ exitoso: false, mensaje: "Índice de empleado inválido." });
    }

    let valorFinal: unknown = valor;
    const camposNumericos = [
      "sueldo", "horasExtras", "impuestoSobreRenta", "decimoTercerMes",
      "vacaciones", "comisiones", "bonificaciones", "combustible",
      "dieta", "salarioEnEspecie", "viaticos", "gastoRepresentacion",
      "impuestoSobreRentaGastoRepresentacion", "decimoTercerMesGastoRepresentacion",
      "primasProduccion", "dividendo", "participacionBeneficioIngresos",
      "gratificacionAguinaldo", "preaviso", "indemnizacion"
    ];
    const camposTexto = ["tipoDocumento", "numeroDocumento", "numeroSeguroSocial", "nombre", "apellido"];

    if (![...camposNumericos, ...camposTexto].includes(campo) || !(valor === null || typeof valor === "string" || typeof valor === "number")) {
      return res.status(400).json({ exitoso: false, mensaje: "Campo o valor no permitido." });
    }

    // Validar antes de enviar a PostgreSQL o registrar una corrección.
    // El límite coincide con nombre_completo VARCHAR(255), incluidos ambos nombres.
    if (typeof valor === "string" && (valor.length > 255 || /[\u0000-\u001f\u007f]/.test(valor))) {
      return res.status(400).json({ exitoso: false, mensaje: "El valor contiene caracteres o longitud no permitidos." });
    }

    if (camposNumericos.includes(campo)) valorFinal = numero(valor);
    else if (campo === "tipoDocumento") valorFinal = canonizarTipoDocumento(valor);
    else valorFinal = String(valor ?? "").trim().normalize("NFC");

    // También aplica al pasaporte, cuyo validador de negocio solo exige contenido.
    if (campo === "numeroDocumento" && !/^[\p{L}\p{N} ./'-]+$/u.test(String(valorFinal))) {
      return res.status(400).json({ exitoso: false, mensaje: "El documento contiene caracteres no permitidos." });
    }
    const candidato = { ...planilla.empleados[indice], [campo]: valorFinal };
    if (`${candidato.nombre} ${candidato.apellido}`.trim().length > 255) {
      return res.status(400).json({ exitoso: false, mensaje: "El nombre completo supera la longitud permitida." });
    }

    const normalizados = planilla.empleados.map((emp, i) => ({ 
      id: `empleado-${i}`, 
      fila: planilla.filas[i] ?? i + 1, 
      empleado: i === indice ? candidato : emp
    }));
    const validados = validarEmpleados(normalizados);
    const errores = validados.flatMap((v) => v.errores);
    const erroresDelCampo = validados[indice].errores.filter((e) => e.campo === campo);
    if (erroresDelCampo.length > 0) {
      return res.status(400).json({
        exitoso: false,
        mensaje: "El valor no es válido para el campo indicado.",
        errores: erroresDelCampo.map(({ campo, mensaje }) => ({ campo, mensaje })),
      });
    }
    planilla.empleados[indice] = candidato;

    const resumenCSS = recalcularCSS(planilla);
    const totalProblemas = errores.length + resumenCSS.totalAnomalias;

    const nuevoEstado = totalProblemas === 0 ? "corregida" : "pendiente";
    
    planilla.errores = errores; 
    planilla.totalErrores = errores.length; 
    planilla.estado = nuevoEstado;

    await actualizarRegistrosValidadosApp(id, validados);
    await sincronizarEstado(id, nuevoEstado, req.sesion!.usuarioOrganizacionId, datosActor(req));
    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);
    
    await guardarEvento({
      planillaId: id, 
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId, 
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "CAMPO_CORREGIDO", 
      descripcion: "Se actualizó un campo en el editor.", 
      metadata: { fila: planilla.filas[indice] ?? indice + 1, campo, nuevoValor: valorFinal },
      ...datosActor(req),
    });

    res.json({ 
      exitoso: true, 
      planilla, 
      totalErrores: errores.length, 
      totalAnomalias: resumenCSS.totalAnomalias 
    });
  } catch (error) {
    // Sprint 6 (mensajes seguros): el detalle queda solo en el log del servidor.
    console.error("Error actualizando empleado:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo actualizar el registro." });
  }
});

app.post("/api/planillas/:id/marcar-corregida", bloquearSiAlterada("marcar la planilla como corregida"), async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);
    if (!planilla) return planillaNoEncontrada(req, res);

    if (planilla.estado === "completada") {
      return res.status(400).json({ exitoso: false, mensaje: "La planilla ya está completada." });
    }

    const normalizados = planilla.empleados.map((emp, i) => ({ id: `empleado-${i}`, fila: planilla.filas[i] ?? i + 1, empleado: emp }));
    const validados = validarEmpleados(normalizados);
    const errores = validados.flatMap((v) => v.errores);
    
    const resumenCSS = recalcularCSS(planilla);
    const totalProblemas = errores.length + resumenCSS.totalAnomalias;

    planilla.errores = errores; 
    planilla.totalErrores = errores.length;

    if (totalProblemas > 0) {
      planilla.estado = "pendiente"; 
      await actualizarRegistrosValidadosApp(id, validados);
      await sincronizarEstado(id, "pendiente", req.sesion!.usuarioOrganizacionId, datosActor(req));
      await guardarMetadatosPlanillaApp(planilla);
      await actualizarResultadoPlanillaApp(planilla);
      return res.status(400).json({ 
        exitoso: false, 
        mensaje: `Todavía hay ${totalProblemas} problemas pendientes (errores o anomalías de cálculo).`, 
        totalErrores: errores.length,
        totalAnomalias: resumenCSS.totalAnomalias
      });
    }

    planilla.estado = "corregida"; 
    await actualizarRegistrosValidadosApp(id, validados);
    await sincronizarEstado(id, "corregida", req.sesion!.usuarioOrganizacionId, datosActor(req));
    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);
    
    await guardarEvento({
      planillaId: id, 
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId, 
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "PLANILLA_CORREGIDA", 
      descripcion: "La planilla fue revalidada y marcada como corregida.",
      ...datosActor(req),
    });

    res.json({ exitoso: true, planilla });
  } catch (error) {
    res.status(500).json({ exitoso: false, mensaje: "No se pudo actualizar el estado de la planilla." });
  }
});

app.get("/api/planillas/:id/descargar", bloquearSiAlterada("descargar la planilla"), async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);

    if (!planilla) return planillaNoEncontrada(req, res);

    const validados = validarEmpleados(
      planilla.empleados.map((empleado, i) => ({
        id: `empleado-${i}`,
        fila: planilla.filas[i] ?? i + 1,
        empleado
      }))
    );
    const erroresActuales = validados.flatMap((e) => e.errores);

    const resumenCSS = recalcularCSS(planilla);
    const totalProblemas = erroresActuales.length + resumenCSS.totalAnomalias;

    if (totalProblemas > 0 || planilla.estado === "pendiente" || planilla.estado === "rechazada") {
      const estadoPrevio = planilla.estado;
      planilla.errores = erroresActuales;
      planilla.totalErrores = erroresActuales.length;
      if (totalProblemas > 0) planilla.estado = "pendiente";

      await actualizarRegistrosValidadosApp(id, validados);
      if (planilla.estado !== estadoPrevio) {
        await sincronizarEstado(id, planilla.estado, req.sesion!.usuarioOrganizacionId, datosActor(req));
      }
      await guardarMetadatosPlanillaApp(planilla);
      await actualizarResultadoPlanillaApp(planilla);

      return res.status(400).json({
        exitoso: false,
        mensaje: `El archivo contiene ${totalProblemas} problemas (errores o anomalías de cálculo). Corrige los datos antes de descargar.`,
        errores: erroresActuales,
        totalAnomalias: resumenCSS.totalAnomalias
      });
    }

    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);

    // Primero se genera el Excel: si falla, cae al catch sin evento ni cambio de estado.
    const buffer = generarExcelSIPE(planilla.empleados, resumenCSS.verificaciones);

    // Cada descarga deja su evento, también las repetidas.
    await guardarEvento({
      planillaId: id,
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "ARCHIVO_DESCARGADO",
      descripcion: "Se generó y descargó el Excel final SIPE.",
      metadata: { origen: "descarga" },
      ...datosActor(req),
    });

    if (planilla.estado !== "completada") {
      planilla.estado = "completada";
      await sincronizarEstado(id, "completada", req.sesion!.usuarioOrganizacionId, datosActor(req));
      await guardarMetadatosPlanillaApp(planilla);
      await actualizarResultadoPlanillaApp(planilla);
    }

    const nombreSeguro = planilla.nombreArchivo.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_");

    res.setHeader("Content-Disposition", `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("X-Planilla-Id", id);

    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Error descargando planilla:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo generar la descarga." });
  }
});

// PB-12: el borrado queda en la bitácora (PLANILLA_ELIMINADA, en la misma transacción)
// y no se permite sobre planillas completadas ni alteradas (409).
app.delete("/api/planillas/:id", bloquearSiAlterada("eliminar la planilla"), async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);
    if (!planilla) return planillaNoEncontrada(req, res);
    if (planilla.estado === "completada") return responderPlanillaCompletada(res);

    const r = await eliminarPlanillaPersistida(id, req.sesion!.organizacionId, {
      ...datosDeBorrado(req),
      motivo: "eliminacion",
    });
    // Rechazos detectados ya dentro de la transacción (otra petición cambió la planilla).
    if (!r.eliminada) {
      if (r.motivo === "COMPLETADA") return responderPlanillaCompletada(res);
      if (r.motivo === "ALTERADA") {
        return res.status(409).json({
          exitoso: false,
          codigo: "INTEGRIDAD_ALTERADA",
          mensaje: "No se puede eliminar la planilla: se detectó una alteración en el archivo original.",
        });
      }
      return planillaNoEncontrada(req, res);
    }
    res.json({ exitoso: true, mensaje: "Planilla eliminada correctamente." });
  } catch (error) {
    console.error("Error eliminando planilla:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo eliminar la planilla." });
  }
});

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Error no controlado:", err);
  if (res.headersSent) return next(err);
  if (err?.type === "entity.parse.failed") return res.status(400).json({ exitoso: false, mensaje: "El cuerpo de la petición no es JSON válido." });
  res.status(500).json({ exitoso: false, mensaje: "Ocurrió un error interno en el servidor." });
});

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
// Se exporta para que las pruebas lo importen con PORT=0 (puerto libre) y lo cierren al terminar.
export const servidor = app.listen(PORT,() => { console.log(`Servidor ejecutándose en http://localhost:${PORT}`); });
iniciarMantenimiento(); // PB-13: purga de intentos y revisión de originales huérfanos, sin tumbar el servidor
