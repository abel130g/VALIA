import { esUuid } from "./service/huella";
import express from "express";
import multer from "multer";
import { randomUUID } from "crypto";

import { procesarArchivo } from "./service/planillaService";
import { ErrorProcesamiento } from "./service/errores";
import { ErrorGemini } from "./service/geminiMapper";
import { verificarPlanilla } from "./service/calculosCSS";

import {
  autenticar,
  requerirRol,
  ROLES_PLANILLAS,
  iniciarSesion,
  obtenerSesion,
  cerrarSesion,
  leerToken,
  ponerCookie,
  borrarCookie,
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
  obtenerPlanillaApp,
  guardarMetadatosPlanillaApp,
  actualizarRegistrosValidadosApp,
  actualizarResultadoPlanillaApp,
  registrarEventoPlanillaApp,
} from "./repositories/planillaAppRepository";

const app = express();

app.use(express.json());
app.use(express.static("public"));

// ============================================================
// RESPUESTA DE ERROR UNIFICADA
// ============================================================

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

/** Recalcula las cuotas obreras y actualiza el snapshot en memoria. */
function recalcularCSS(planilla: PlanillaGuardada) {
  const resumen = verificarPlanilla(
    planilla.empleados,
    planilla.declarados ?? [],
    planilla.filas
  );

  planilla.verificacionCSS = resumen.verificaciones;
  planilla.totalAnomalias = resumen.totalAnomalias;
  return resumen;
}

// ============================================================
// MULTER
// ============================================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const tiposPermitidos = [
      "text/csv",
      "text/plain",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/pdf"
    ];

    if (tiposPermitidos.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Formato de archivo no permitido. Solo se permiten PDF, CSV, XLS y XLSX."));
    }
  }
});

// ============================================================
// TEST
// ============================================================

app.get("/test", (req, res) => {
  res.json({ exitoso: true, mensaje: "API funcionando correctamente" });
});

app.get("/api/health/db", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ exitoso: true, database: "connected" });
  } catch (error) {
    console.error("Error de conexión con PostgreSQL:", error);
    res.status(503).json({ exitoso: false, database: "unavailable" });
  }
});

// ============================================================
// AUTENTICACIÓN (rutas públicas)
// ============================================================

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" || typeof password !== "string" ||
      !email || !password || email.length > 255 || password.length > 128
    ) {
      return res.status(400).json({ exitoso: false, mensaje: "Correo y contraseña son obligatorios." });
    }

    const clave = `${req.ip}|${email.toLowerCase()}`;
    if (estaBloqueado(clave)) {
      return res.status(429).json({
        exitoso: false,
        mensaje: "Demasiados intentos. Intenta de nuevo en unos minutos."
      });
    }

    const token = await iniciarSesion(
      email, password, req.ip ?? "", req.headers["user-agent"] ?? ""
    );
    if (!token) {
      registrarFallo(clave);
      return res.status(401).json({ exitoso: false, mensaje: "Correo o contraseña incorrectos." });
    }

    limpiarFallos(clave);
    ponerCookie(res, token);

    const s = await obtenerSesion(token);
    res.json({
      exitoso: true,
      usuario: s && {
        nombre: s.nombre,
        email: s.email,
        organizacion: s.organizacion,
        roles: s.roles
      }
    });
  } catch (error) {
    console.error("Error en login:", error);
    res.status(500).json({ exitoso: false, mensaje: "Error interno." });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  try {
    const token = leerToken(req);
    if (token) await cerrarSesion(token);
  } catch (error) {
    console.error("Error en logout:", error);
  }
  borrarCookie(res);
  res.json({ exitoso: true });
});

app.get("/api/auth/me", autenticar, (req, res) => {
  const s = req.sesion!;
  res.json({
    exitoso: true,
    usuario: {
      nombre: s.nombre,
      email: s.email,
      organizacion: s.organizacion,
      roles: s.roles
    }
  });
});

// ============================================================
// MIDDLEWARE DE PROTECCIÓN PARA /api/planillas
// ============================================================
// A partir de aquí, TODAS las rutas /api/planillas/* requieren
// sesión válida y uno de los roles permitidos.

app.use("/api/planillas", autenticar, requerirRol(...ROLES_PLANILLAS));

// Seguridad (Sprint 5): un :id que no es UUID nunca llega a PostgreSQL.
// Antes, "..%2Fpackage" o "1' OR '1'='1" provocaban un error de tipo uuid (HTTP 500).
app.param("id", (req, res, next, id) => {
  if (!esUuid(String(id))) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }
  next();
});

// ============================================================
// SUBIR / PROCESAR PLANILLA
// ============================================================

app.post("/api/planillas", (req, res) => {
  upload.single("archivo")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ exitoso: false, mensaje: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ exitoso: false, mensaje: "No se recibió ningún archivo." });
    }

    try {
      const estandar = await procesarArchivo(req.file.buffer, req.file.originalname);

      const validados: EmpleadoValidado[] = validarEmpleados(estandar.empleados);
      const todosLosErrores: ErrorValidacion[] = validados.flatMap((v) => v.errores);
      const empleados: EmpleadoSIPE[] = validados.map((v) => v.empleado);
      const filas: number[] = validados.map((v) => v.fila);

      const resumenCSS = verificarPlanilla(empleados, estandar.declarados, filas);

      // ---------------------------------------------
      // IDENTIFICADOR DE LA PLANILLA
      // ---------------------------------------------
      const id = randomUUID();

      const planilla: PlanillaGuardada = {
        id,
        organizacionId: req.sesion!.organizacionId,
        usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
        nombreEmpresa: estandar.nombreEmpresa,
        periodo: estandar.periodo,
        nombreArchivo: req.file.originalname,
        fechaCarga: new Date().toISOString(),
        estado: todosLosErrores.length === 0 ? "completada" : "pendiente",
        totalEmpleados: empleados.length,
        totalErrores: todosLosErrores.length,
        empleados,
        filas,
        errores: todosLosErrores,
        formato: estandar.formato,
        declarados: estandar.declarados,
        verificacionCSS: resumenCSS.verificaciones,
        totalAnomalias: resumenCSS.totalAnomalias,
        camposInferidos: estandar.camposInferidos
      };

      // ---------------------------------------------
      // POSTGRESQL ES LA FUENTE DE VERDAD
      // Si la persistencia falla, la operación no se considera exitosa.
      // ---------------------------------------------
      await guardarPlanillaProcesada({
        idAlmacen: id,
        organizacionId: req.sesion!.organizacionId,
        usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
        empleados: validados,
        nombreArchivo: req.file.originalname,
        buffer: req.file.buffer,
        periodo: estandar.periodo,
        snapshot: planilla,
      });

      if (estandar.camposInferidos.length > 0) {
        console.log(`[VALIA] ${id}: ${estandar.camposInferidos.length} campos completados por el sistema.`);
      }

      // ---------------------------------------------
      // RESPUESTA
      // ---------------------------------------------

      // SIN ERRORES → descarga inmediata del Excel
      if (todosLosErrores.length === 0) {
        const bufferExcel = generarExcelSIPE(empleados, resumenCSS.verificaciones);

        const nombreBase = req.file.originalname.replace(/\.[^/.]+$/, "");
        const nombreSeguro = nombreBase.replace(/[^a-zA-Z0-9._-]/g, "_");

        res.setHeader("Content-Disposition", `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("X-Planilla-Id", id);
        res.setHeader("X-Empleados", String(empleados.length));
        res.setHeader("X-Advertencias", String(resumenCSS.totalAnomalias));
        res.setHeader("X-Anomalias", String(resumenCSS.totalAnomalias));
        res.setHeader("X-Campos-Inferidos", String(estandar.camposInferidos.length));
        res.setHeader(
          "Access-Control-Expose-Headers",
          "Content-Disposition, X-Planilla-Id, X-Empleados, X-Advertencias, X-Anomalias, X-Campos-Inferidos"
        );

        return res.status(200).send(bufferExcel);
      }

      // CON ERRORES → JSON, frontend redirige a revisión
      return res.status(422).json({
        exitoso: false,
        requiereRevision: true,
        id,
        mensaje: `La planilla tiene ${todosLosErrores.length} errores que deben corregirse antes de descargar.`,
        totalEmpleados: empleados.length,
        totalErrores: todosLosErrores.length,
        totalAnomalias: resumenCSS.totalAnomalias,
        totalCamposInferidos: estandar.camposInferidos.length
      });

    } catch (error) {
      return responderError(res, error);
    }
  });
});

// ============================================================
// LISTAR PLANILLAS (PostgreSQL, filtrado por organización)
// ============================================================

app.get("/api/planillas", async (req, res) => {
  try {
    const planillas = await listarPlanillasApp(req.sesion!.organizacionId);
    res.json({ exitoso: true, planillas });
  } catch (error) {
    console.error("Error listando planillas:", error);
    res.status(500).json({ exitoso: false, mensaje: "Error listando planillas." });
  }
});

// ============================================================
// DETALLE DE UNA PLANILLA (PostgreSQL + organización)
// ============================================================

app.get("/api/planillas/:id", async (req, res) => {
  try {
    const planilla = await obtenerPlanillaApp(
      req.params.id,
      req.sesion!.organizacionId
    );

    if (!planilla) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }

    res.json({ exitoso: true, planilla });
  } catch (error) {
    console.error("Error obteniendo planilla:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo consultar la planilla." });
  }
});

// ============================================================
// ACTUALIZAR EMPLEADO
// ============================================================

app.patch("/api/planillas/:id/empleados/:indice", express.json(), bloquearSiAlterada("editar la planilla"), async (req, res) => {
  try {
    const id = req.params.id;
    const indice = Number(req.params.indice);
    const { campo, valor } = req.body || {};

    if (!campo) {
      return res.status(400).json({ exitoso: false, mensaje: "Falta el campo a actualizar." });
    }

    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);
    if (!planilla) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }

    if (!Number.isInteger(indice) || indice < 0 || indice >= planilla.empleados.length) {
      return res.status(400).json({ exitoso: false, mensaje: "Índice de empleado inválido." });
    }

    let valorFinal: unknown = valor;

    const camposNumericos: (keyof EmpleadoSIPE)[] = [
      "sueldo", "horasExtras", "impuestoSobreRenta", "decimoTercerMes",
      "vacaciones", "comisiones", "bonificaciones", "combustible",
      "dieta", "salarioEnEspecie", "viaticos", "gastoRepresentacion",
      "impuestoSobreRentaGastoRepresentacion",
      "decimoTercerMesGastoRepresentacion", "primasProduccion",
      "dividendo", "participacionBeneficioIngresos",
      "gratificacionAguinaldo", "preaviso", "indemnizacion"
    ];

    const camposTexto = [
      "tipoDocumento", "numeroDocumento", "numeroSeguroSocial", "nombre", "apellido"
    ];

    if (
      ![...camposNumericos, ...camposTexto].includes(campo) ||
      !(valor === null || typeof valor === "string" || typeof valor === "number")
    ) {
      return res.status(400).json({ exitoso: false, mensaje: "Campo o valor no permitido." });
    }

    if (camposNumericos.includes(campo as keyof EmpleadoSIPE)) {
      valorFinal = numero(valor);
    } else if (campo === "tipoDocumento") {
      valorFinal = canonizarTipoDocumento(valor);
    } else {
      valorFinal = String(valor ?? "").trim();
    }

    (planilla.empleados[indice] as any)[campo] = valorFinal;

    const estadoPrevio = planilla.estado;
    const normalizados: EmpleadoNormalizado[] = planilla.empleados.map((emp, i) => ({
      id: `empleado-${i}`,
      fila: planilla.filas[i] ?? i + 1,
      empleado: emp
    }));

    const validados = validarEmpleados(normalizados);
    const errores = validados.flatMap((v) => v.errores);

    const nuevoEstado =
      errores.length === 0
        ? estadoPrevio === "completada"
          ? "completada"
          : "corregida"
        : "pendiente";

    planilla.errores = errores;
    planilla.totalErrores = errores.length;
    planilla.estado = nuevoEstado;

    const resumenCSS = recalcularCSS(planilla);

    // PostgreSQL es la única fuente persistente de la edición.
    await actualizarRegistrosValidadosApp(id, validados);
    if (nuevoEstado !== estadoPrevio) {
      await sincronizarEstado(id, nuevoEstado, req.sesion!.usuarioOrganizacionId);
    }
    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);
    await registrarEventoPlanillaApp({
      planillaId: id,
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "CAMPO_CORREGIDO",
      descripcion: "Se actualizó un campo de un registro de la planilla.",
      metadata: { fila: planilla.filas[indice] ?? indice + 1, campo },
    });

    res.json({
      exitoso: true,
      planilla,
      totalErrores: errores.length,
      totalAnomalias: resumenCSS.totalAnomalias
    });
  } catch (error) {
    console.error("Error actualizando empleado:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo actualizar el registro." });
  }
});

// ============================================================
// MARCAR COMO CORREGIDA (revalida todo)
// ============================================================

app.post("/api/planillas/:id/marcar-corregida", bloquearSiAlterada("marcar la planilla como corregida"), async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);

    if (!planilla) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }

    const estadoPrevio = planilla.estado;
    const normalizados: EmpleadoNormalizado[] = planilla.empleados.map((emp, i) => ({
      id: `empleado-${i}`,
      fila: planilla.filas[i] ?? i + 1,
      empleado: emp
    }));

    const validados = validarEmpleados(normalizados);
    const errores = validados.flatMap((v) => v.errores);

    planilla.errores = errores;
    planilla.totalErrores = errores.length;

    if (errores.length > 0) {
      planilla.estado = "pendiente";
      recalcularCSS(planilla);
      await actualizarRegistrosValidadosApp(id, validados);
      if (estadoPrevio !== "pendiente") {
        await sincronizarEstado(id, "pendiente", req.sesion!.usuarioOrganizacionId);
      }
      await guardarMetadatosPlanillaApp(planilla);
      await actualizarResultadoPlanillaApp(planilla);

      return res.status(400).json({
        exitoso: false,
        mensaje: `Todavía hay ${errores.length} errores pendientes. Corrígelos antes de marcar como corregida.`,
        totalErrores: errores.length
      });
    }

    planilla.estado = "corregida";
    recalcularCSS(planilla);
    await actualizarRegistrosValidadosApp(id, validados);
    if (estadoPrevio !== "corregida") {
      await sincronizarEstado(id, "corregida", req.sesion!.usuarioOrganizacionId);
    }
    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);
    await registrarEventoPlanillaApp({
      planillaId: id,
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "PLANILLA_CORREGIDA",
      descripcion: "La planilla fue revalidada sin errores pendientes.",
    });

    res.json({ exitoso: true, planilla });
  } catch (error) {
    console.error("Error marcando planilla como corregida:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo actualizar el estado de la planilla." });
  }
});

// ============================================================
// DESCARGAR EXCEL
// ============================================================

app.get("/api/planillas/:id/descargar", bloquearSiAlterada("descargar la planilla"), async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);

    if (!planilla) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }

    const validados = validarEmpleados(
      planilla.empleados.map((empleado, i) => ({
        id: `empleado-${i}`,
        fila: planilla.filas[i] ?? i + 1,
        empleado
      }))
    );
    const erroresActuales = validados.flatMap((e) => e.errores);

    if (erroresActuales.length > 0 || planilla.estado === "pendiente" || planilla.estado === "rechazada") {
      const estadoPrevio = planilla.estado;
      planilla.errores = erroresActuales;
      planilla.totalErrores = erroresActuales.length;
      if (erroresActuales.length > 0) planilla.estado = "pendiente";

      recalcularCSS(planilla);
      await actualizarRegistrosValidadosApp(id, validados);
      if (planilla.estado !== estadoPrevio) {
        await sincronizarEstado(id, planilla.estado, req.sesion!.usuarioOrganizacionId);
      }
      await guardarMetadatosPlanillaApp(planilla);
      await actualizarResultadoPlanillaApp(planilla);

      return res.status(400).json({
        exitoso: false,
        mensaje: "Revisa y corrige los errores antes de descargar.",
        errores: erroresActuales
      });
    }

    const resumenCSS = recalcularCSS(planilla);
    await guardarMetadatosPlanillaApp(planilla);
    await actualizarResultadoPlanillaApp(planilla);
    await registrarEventoPlanillaApp({
      planillaId: id,
      usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
      organizacionId: req.sesion!.organizacionId,
      tipoEvento: "ARCHIVO_DESCARGADO",
      descripcion: "Se generó y descargó el archivo de salida SIPE.",
    });

    const buffer = generarExcelSIPE(planilla.empleados, resumenCSS.verificaciones);

    const nombreBase = planilla.nombreArchivo.replace(/\.[^/.]+$/, "");
    const nombreSeguro = nombreBase.replace(/[^a-zA-Z0-9._-]/g, "_");

    res.setHeader("Content-Disposition", `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("X-Planilla-Id", id);

    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Error descargando planilla:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo generar la descarga." });
  }
});

// ============================================================
// ELIMINAR PLANILLA
// ============================================================

app.delete("/api/planillas/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const planilla = await obtenerPlanillaApp(id, req.sesion!.organizacionId);

    if (!planilla) {
      return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
    }

    await eliminarPlanillaPersistida(id);
    res.json({ exitoso: true, mensaje: "Planilla eliminada correctamente." });
  } catch (error) {
    console.error("Error eliminando planilla:", error);
    res.status(500).json({ exitoso: false, mensaje: "No se pudo eliminar la planilla." });
  }
});

// ============================================================
// ERROR HANDLER (SIEMPRE AL FINAL)
// ============================================================

app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    console.error("Error no controlado:", err);

    if (res.headersSent) return next(err);

    // Seguridad (Sprint 5): JSON malformado es un error del cliente, no del servidor.
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({ exitoso: false, mensaje: "El cuerpo de la petición no es JSON válido." });
    }

    res.status(500).json({
      exitoso: false,
      mensaje: "Ocurrió un error interno en el servidor."
    });
  }
);

// ============================================================
// SERVIDOR
// ============================================================

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});