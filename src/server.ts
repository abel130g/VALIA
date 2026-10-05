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

import {
  guardarPlanilla,
  obtenerPlanilla,
  listarPlanillas,
  actualizarEmpleado,
  reemplazarErrores,
  actualizarVerificacionCSS,
  eliminarPlanilla,
  PlanillaGuardada
} from "./service/almacen";

import {
  guardarPlanillaProcesada,
  sincronizarEmpleado,
  sincronizarEstado,
  eliminarPlanillaPersistida,
} from "./repositories/persistenciaplanilla";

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

/** Recalcula las cuotas obreras de una planilla guardada. */
function recalcularCSS(planilla: PlanillaGuardada) {
  const resumen = verificarPlanilla(
    planilla.empleados,
    planilla.declarados ?? [],
    planilla.filas
  );

  actualizarVerificacionCSS(planilla.id, resumen.verificaciones, resumen.totalAnomalias);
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
      // GUARDAR EN ALMACÉN (JSON en disco)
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

      guardarPlanilla(planilla);

      // ---------------------------------------------
      // GUARDAR EN POSTGRESQL (best-effort, no bloquea)
      // ---------------------------------------------
      try {
        await guardarPlanillaProcesada({
          idAlmacen: id,
          organizacionId: req.sesion!.organizacionId,
          usuarioOrganizacionId: req.sesion!.usuarioOrganizacionId,
          empleados: validados,
          nombreArchivo: req.file.originalname,
          buffer: req.file.buffer,
          periodo: estandar.periodo,
        });
      } catch (e) {
        console.error("[VALIA] No se pudo guardar en PostgreSQL:", e);
      }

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
// LISTAR PLANILLAS (filtrado por organización)
// ============================================================

app.get("/api/planillas", (req, res) => {
  try {
    const organizacionId = req.sesion!.organizacionId;

    const planillas = listarPlanillas()
      .filter((p) => p.organizacionId === organizacionId)
      .map((p) => ({
        id: p.id,
        nombreEmpresa: p.nombreEmpresa,
        periodo: p.periodo,
        nombreArchivo: p.nombreArchivo,
        fechaCarga: p.fechaCarga,
        estado: p.estado,
        totalEmpleados: p.totalEmpleados,
        totalErrores: p.totalErrores,
        totalAnomalias: p.totalAnomalias ?? 0
      }));

    res.json({ exitoso: true, planillas });
  } catch (error: any) {
    console.error("Error listando planillas:", error);
    res.status(500).json({ exitoso: false, mensaje: "Error listando planillas." });
  }
});

// ============================================================
// DETALLE DE UNA PLANILLA (filtrado por organización)
// ============================================================

app.get("/api/planillas/:id", (req, res) => {
  const planilla = obtenerPlanilla(req.params.id);

  if (!planilla || planilla.organizacionId !== req.sesion!.organizacionId) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }

  res.json({ exitoso: true, planilla });
});

// ============================================================
// ACTUALIZAR EMPLEADO
// ============================================================

app.patch("/api/planillas/:id/empleados/:indice", express.json(), async (req, res) => {
  const id = req.params.id;
  const indice = Number(req.params.indice);
  const { campo, valor } = req.body || {};

  if (!campo) {
    return res.status(400).json({ exitoso: false, mensaje: "Falta el campo a actualizar." });
  }

  const planilla = obtenerPlanilla(id);
  if (!planilla || planilla.organizacionId !== req.sesion!.organizacionId) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }

  if (!Number.isInteger(indice) || indice < 0 || indice >= planilla.empleados.length) {
    return res.status(400).json({ exitoso: false, mensaje: "Índice de empleado inválido." });
  }

  // Coerción según el campo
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

  actualizarEmpleado(id, indice, campo as keyof EmpleadoSIPE, valorFinal);

  // Revalidar TODA la planilla
  const actualizada = obtenerPlanilla(id)!;
  const estadoPrevio = actualizada.estado;

  const normalizados: EmpleadoNormalizado[] = actualizada.empleados.map((emp, i) => ({
    id: `empleado-${i}`,
    fila: actualizada.filas[i] ?? i + 1,
    empleado: emp
  }));

  const validados = validarEmpleados(normalizados);
  const errores = validados.flatMap((v) => v.errores);

  const nuevoEstado =
    errores.length === 0
      ? actualizada.estado === "completada"
        ? "completada"
        : "corregida"
      : "pendiente";

  reemplazarErrores(id, errores, nuevoEstado);

  // Sincronizar con PostgreSQL (best-effort)
  try {
    await sincronizarEmpleado(
      id,
      actualizada.filas[indice] ?? indice + 1,
      actualizada.empleados[indice],
      validados[indice]?.valido ?? false
    );

    if (nuevoEstado !== estadoPrevio) {
      await sincronizarEstado(id, nuevoEstado, req.sesion!.usuarioOrganizacionId);
    }
  } catch (e) {
    console.error("[VALIA] No se pudo sincronizar con PostgreSQL:", e);
  }

  // Recalcular CSS tras la edición (por si cambió el sueldo)
  const resumenCSS = recalcularCSS(obtenerPlanilla(id)!);

  const final = obtenerPlanilla(id)!;

  res.json({
    exitoso: true,
    planilla: final,
    totalErrores: errores.length,
    totalAnomalias: resumenCSS.totalAnomalias
  });
});

// ============================================================
// MARCAR COMO CORREGIDA (revalida todo)
// ============================================================

app.post("/api/planillas/:id/marcar-corregida", async (req, res) => {
  const id = req.params.id;
  const planilla = obtenerPlanilla(id);

  if (!planilla || planilla.organizacionId !== req.sesion!.organizacionId) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }

  const normalizados: EmpleadoNormalizado[] = planilla.empleados.map((emp, i) => ({
    id: `empleado-${i}`,
    fila: planilla.filas[i] ?? i + 1,
    empleado: emp
  }));

  const validados = validarEmpleados(normalizados);
  const errores = validados.flatMap((v) => v.errores);

  if (errores.length > 0) {
    reemplazarErrores(id, errores, "pendiente");
    return res.status(400).json({
      exitoso: false,
      mensaje: `Todavía hay ${errores.length} errores pendientes. Corrígelos antes de marcar como corregida.`,
      totalErrores: errores.length
    });
  }

  reemplazarErrores(id, [], "corregida");

  try {
    await sincronizarEstado(id, "corregida", req.sesion!.usuarioOrganizacionId);
  } catch (e) {
    console.error("[VALIA] No se pudo sincronizar con PostgreSQL:", e);
  }

  recalcularCSS(obtenerPlanilla(id)!);

  const final = obtenerPlanilla(id)!;
  res.json({ exitoso: true, planilla: final });
});

// ============================================================
// DESCARGAR EXCEL
// ============================================================

app.get("/api/planillas/:id/descargar", (req, res) => {
  const id = req.params.id;
  const planilla = obtenerPlanilla(id);

  if (!planilla || planilla.organizacionId !== req.sesion!.organizacionId) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }

  // Revalidar antes de cada descarga
  const erroresActuales = validarEmpleados(
    planilla.empleados.map((empleado, i) => ({
      id: `empleado-${i}`,
      fila: planilla.filas[i] ?? i + 1,
      empleado
    }))
  ).flatMap((e) => e.errores);

  if (erroresActuales.length > 0 || planilla.estado === "pendiente") {
    if (erroresActuales.length) {
      reemplazarErrores(id, erroresActuales, "pendiente");
    }
    return res.status(400).json({
      exitoso: false,
      mensaje: "Revisa y corrige los errores antes de descargar.",
      errores: erroresActuales
    });
  }

  const verificaciones = planilla.declarados
    ? recalcularCSS(planilla).verificaciones
    : undefined;

  const buffer = generarExcelSIPE(planilla.empleados, verificaciones);

  const nombreBase = planilla.nombreArchivo.replace(/\.[^/.]+$/, "");
  const nombreSeguro = nombreBase.replace(/[^a-zA-Z0-9._-]/g, "_");

  res.setHeader("Content-Disposition", `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("X-Planilla-Id", id);

  return res.status(200).send(buffer);
});

// ============================================================
// ELIMINAR PLANILLA
// ============================================================
// IMPORTANTE: Esta ruta debe ir ANTES del error handler global.

app.delete("/api/planillas/:id", async (req, res) => {
  const id = req.params.id;

  const planilla = obtenerPlanilla(id);
  if (!planilla || planilla.organizacionId !== req.sesion!.organizacionId) {
    return res.status(404).json({ exitoso: false, mensaje: "Planilla no encontrada." });
  }

  try {
    eliminarPlanilla(id);

    try {
      await eliminarPlanillaPersistida(id);
    } catch (e) {
      console.error("[VALIA] No se pudo eliminar de PostgreSQL:", e);
    }

    res.json({ exitoso: true, mensaje: "Planilla eliminada correctamente." });
  } catch (error: any) {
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