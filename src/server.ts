import express from "express";
import multer from "multer";

import { extraerInformacion } from "./service/extractor";

import {
  mapearColumnasConGemini,
  extraerPDFConGemini
} from "./service/geminiMapper";

import {
  detectarFilaEncabezado,
  numero,
  canonizarTipoDocumento,
  normalizarFilas,
  normalizarObjetosPDF,
  validarEmpleados,
  validarUnEmpleado,
  detectarNombreEmpresa,
  detectarPeriodo,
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
  generarId,
  eliminarPlanilla,           // ← nuevo
  PlanillaGuardada
} from "./service/almacen";

const app = express();

app.use(express.json());
app.use(express.static("public"));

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
      cb(
        new Error(
          "Formato de archivo no permitido. Solo se permiten PDF, CSV, XLS y XLSX."
        )
      );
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
// SUBIR / PROCESAR PLANILLA
// ============================================================

app.post("/api/planillas", (req, res) => {
  upload.single("archivo")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        exitoso: false,
        mensaje: err.message
      });
    }

    if (!req.file) {
      return res.status(400).json({
        exitoso: false,
        mensaje: "No se recibió ningún archivo."
      });
    }

    try {
      const resultadoExtraccion = await extraerInformacion(
        req.file.buffer,
        req.file.originalname
      );

      let normalizados: EmpleadoNormalizado[] = [];
      let nombreEmpresa = "SIN_EMPRESA";
      let periodo = (() => {
        const hoy = new Date();
        return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
      })();

      // ---------------------------------------------
      // EXCEL / CSV
      // ---------------------------------------------
      if (
        resultadoExtraccion.tipo === "excel" &&
        resultadoExtraccion.hojas?.[0]?.filas
      ) {
        const filasHoja = resultadoExtraccion.hojas[0].filas;
        const indiceEncabezado = detectarFilaEncabezado(filasHoja);

        // Detectar empresa y período
        nombreEmpresa = detectarNombreEmpresa(filasHoja, indiceEncabezado);
        periodo = detectarPeriodo(filasHoja, indiceEncabezado);

        const tabla = filasHoja.slice(indiceEncabezado);
        if (!tabla.length) {
          return res.status(422).json({
            exitoso: false,
            mensaje: "No se encontró información tabular en el archivo."
          });
        }

        const encabezados = (tabla[0] || []).map((v) =>
          String(v ?? "").trim()
        );

        if (encabezados.filter((e) => e.length > 0).length === 0) {
          return res.status(422).json({
            exitoso: false,
            mensaje: "No se pudieron identificar encabezados en el archivo."
          });
        }

        const mapeo = await mapearColumnasConGemini(encabezados);
        normalizados = normalizarFilas(tabla, mapeo, indiceEncabezado);
      }

      // ---------------------------------------------
      // PDF
      // ---------------------------------------------
      else if (
        resultadoExtraccion.tipo === "pdf" &&
        resultadoExtraccion.texto
      ) {
        const resultadoPDF = await extraerPDFConGemini(
          resultadoExtraccion.buffer!
        );

        if (!resultadoPDF.esPlanilla) {
          return res.status(422).json({
            exitoso: false,
            mensaje: "El documento no corresponde a una planilla laboral.",
            errores: resultadoPDF.errores
          });
        }

        normalizados = normalizarObjetosPDF(
          resultadoPDF.trabajadores
        );
      }

      // ---------------------------------------------
      // NO RECONOCIDO
      // ---------------------------------------------
      else {
        return res.status(422).json({
          exitoso: false,
          mensaje: "No se pudo extraer contenido válido del archivo."
        });
      }

      if (normalizados.length === 0) {
        return res.status(422).json({
          exitoso: false,
          mensaje: "No se identificó ningún empleado en el archivo."
        });
      }

      // =============================================
      // VALIDAR
      // =============================================
      const validados: EmpleadoValidado[] = validarEmpleados(normalizados);

      const todosLosErrores: ErrorValidacion[] = validados.flatMap(
        (v) => v.errores
      );

      const empleados: EmpleadoSIPE[] = validados.map((v) => v.empleado);
      const filas: number[] = validados.map((v) => v.fila);

      // =============================================
      // GUARDAR EN ALMACÉN
      // =============================================
      const id = generarId(nombreEmpresa, periodo);

      const planilla: PlanillaGuardada = {
        id,
        nombreEmpresa,
        periodo,
        nombreArchivo: req.file.originalname,
        fechaCarga: new Date().toISOString(),
        estado: todosLosErrores.length === 0 ? "completada" : "pendiente",
        totalEmpleados: empleados.length,
        totalErrores: todosLosErrores.length,
        empleados,
        filas,
        errores: todosLosErrores
      };

      guardarPlanilla(planilla);

      // =============================================
      // RESPUESTA
      // =============================================

      // SIN ERRORES → descarga inmediata
      if (todosLosErrores.length === 0) {
        const bufferExcel = generarExcelSIPE(empleados);

        const nombreBase = req.file.originalname.replace(/\.[^/.]+$/, "");
        const nombreSeguro = nombreBase.replace(/[^a-zA-Z0-9._-]/g, "_");

        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`
        );
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("X-Planilla-Id", id);
        res.setHeader("X-Empleados", String(empleados.length));
        res.setHeader("X-Advertencias", "0");
        res.setHeader(
          "Access-Control-Expose-Headers",
          "Content-Disposition, X-Planilla-Id, X-Empleados, X-Advertencias"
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
        totalErrores: todosLosErrores.length
      });

    } catch (error: any) {
      console.error("Error procesando planilla:", error);

      return res.status(500).json({
        exitoso: false,
        mensaje: "Error interno procesando el archivo.",
        detalle: error?.message || "Error desconocido"
      });
    }
  });
});

// ============================================================
// LISTAR PLANILLAS
// ============================================================

app.get("/api/planillas", (req, res) => {
  try {
    const planillas = listarPlanillas().map((p) => ({
      id: p.id,
      nombreEmpresa: p.nombreEmpresa,
      periodo: p.periodo,
      nombreArchivo: p.nombreArchivo,
      fechaCarga: p.fechaCarga,
      estado: p.estado,
      totalEmpleados: p.totalEmpleados,
      totalErrores: p.totalErrores
    }));

    res.json({ exitoso: true, planillas });
  } catch (error: any) {
    res.status(500).json({
      exitoso: false,
      mensaje: "Error listando planillas.",
      detalle: error?.message
    });
  }
});

// ============================================================
// DETALLE DE UNA PLANILLA
// ============================================================

app.get("/api/planillas/:id", (req, res) => {
  const planilla = obtenerPlanilla(req.params.id);

  if (!planilla) {
    return res.status(404).json({
      exitoso: false,
      mensaje: "Planilla no encontrada."
    });
  }

  res.json({ exitoso: true, planilla });
});

// ============================================================
// ACTUALIZAR EMPLEADO
// ============================================================

app.patch(
  "/api/planillas/:id/empleados/:indice",
  express.json(),
  (req, res) => {
    const id = req.params.id;
    const indice = Number(req.params.indice);
    const { campo, valor } = req.body || {};

    if (!campo) {
      return res.status(400).json({
        exitoso: false,
        mensaje: "Falta el campo a actualizar."
      });
    }

    const planilla = obtenerPlanilla(id);
    if (!planilla) {
      return res.status(404).json({
        exitoso: false,
        mensaje: "Planilla no encontrada."
      });
    }

    if (!Number.isInteger(indice) || indice < 0 || indice >= planilla.empleados.length) {
      return res.status(400).json({
        exitoso: false,
        mensaje: "Índice de empleado inválido."
      });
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

    const camposTexto = ["tipoDocumento", "numeroDocumento", "numeroSeguroSocial", "nombre", "apellido"];
    if (![...camposNumericos, ...camposTexto].includes(campo) ||
        !(valor === null || typeof valor === "string" || typeof valor === "number")) {
      return res.status(400).json({ exitoso: false, mensaje: "Campo o valor no permitido." });
    }
    if (camposNumericos.includes(campo as keyof EmpleadoSIPE)) valorFinal = numero(valor);
    else if (campo === "tipoDocumento") valorFinal = canonizarTipoDocumento(valor);
    else valorFinal = String(valor ?? "").trim();

    // Actualizar el empleado
    actualizarEmpleado(id, indice, campo as keyof EmpleadoSIPE, valorFinal);

    // Revalidar TODA la planilla
    const actualizada = obtenerPlanilla(id)!;
    const normalizados: EmpleadoNormalizado[] = actualizada.empleados.map(
      (emp, i) => ({
        id: `empleado-${i}`,
        fila: actualizada.filas[i] ?? i + 1,
        empleado: emp
      })
    );

    const validados = validarEmpleados(normalizados);
    const errores = validados.flatMap((v) => v.errores);

    const nuevoEstado =
      errores.length === 0
        ? actualizada.estado === "completada"
          ? "completada"
          : "corregida"
        : "pendiente";

    reemplazarErrores(id, errores, nuevoEstado);

    const final = obtenerPlanilla(id)!;

    res.json({
      exitoso: true,
      planilla: final,
      totalErrores: errores.length
    });
  }
);

// ============================================================
// MARCAR COMO CORREGIDA (revalida todo por seguridad)
// ============================================================

app.post("/api/planillas/:id/marcar-corregida", (req, res) => {
  const id = req.params.id;
  const planilla = obtenerPlanilla(id);

  if (!planilla) {
    return res.status(404).json({
      exitoso: false,
      mensaje: "Planilla no encontrada."
    });
  }

  // Revalidar TODO
  const normalizados: EmpleadoNormalizado[] = planilla.empleados.map(
    (emp, i) => ({
      id: `empleado-${i}`,
      fila: planilla.filas[i] ?? i + 1,
      empleado: emp
    })
  );

  const validados = validarEmpleados(normalizados);
  const errores = validados.flatMap((v) => v.errores);

  if (errores.length > 0) {
    // Sigue habiendo errores → rechazar
    reemplazarErrores(id, errores, "pendiente");

    return res.status(400).json({
      exitoso: false,
      mensaje: `Todavía hay ${errores.length} errores pendientes. Corrígelos antes de marcar como corregida.`,
      totalErrores: errores.length
    });
  }

  reemplazarErrores(id, [], "corregida");

  const final = obtenerPlanilla(id)!;

  res.json({ exitoso: true, planilla: final });
});

// ============================================================
// DESCARGAR EXCEL
// ============================================================

app.get("/api/planillas/:id/descargar", (req, res) => {
  const id = req.params.id;
  const planilla = obtenerPlanilla(id);

  if (!planilla) {
    return res.status(404).json({
      exitoso: false,
      mensaje: "Planilla no encontrada."
    });
  }

  // Revalidar los datos reales antes de cada descarga, incluso tras re-ediciones.
  const erroresActuales = validarEmpleados(planilla.empleados.map((empleado, i) => ({
    id: `empleado-${i}`, fila: planilla.filas[i] ?? i + 1, empleado
  }))).flatMap(e => e.errores);
  if (erroresActuales.length > 0 || planilla.estado === "pendiente") {
    if (erroresActuales.length) reemplazarErrores(id, erroresActuales, "pendiente");
    return res.status(400).json({ exitoso: false,
      mensaje: "Revisa y corrige los errores antes de descargar.", errores: erroresActuales });
  }

  const buffer = generarExcelSIPE(planilla.empleados);

  const nombreBase = planilla.nombreArchivo.replace(/\.[^/.]+$/, "");
  const nombreSeguro = nombreBase.replace(/[^a-zA-Z0-9._-]/g, "_");

  res.setHeader(
    "Content-Disposition",
    `attachment; filename="Extraccion_${nombreSeguro}.xlsx"`
  );
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader("X-Planilla-Id", id);

  return res.status(200).send(buffer);
});

// ============================================================
// ERROR HANDLER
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
      mensaje: "Ocurrió un error interno en el servidor.",
      detalle: err?.message || "Error desconocido"
    });
  }
);
// ============================================================
// ELIMINAR PLANILLA
// ============================================================

app.delete("/api/planillas/:id", (req, res) => {
  const id = req.params.id;

  const planilla = obtenerPlanilla(id);
  if (!planilla) {
    return res.status(404).json({
      exitoso: false,
      mensaje: "Planilla no encontrada."
    });
  }

  try {
    eliminarPlanilla(id);
    res.json({
      exitoso: true,
      mensaje: "Planilla eliminada correctamente."
    });
  } catch (error: any) {
    res.status(500).json({
      exitoso: false,
      mensaje: "No se pudo eliminar la planilla.",
      detalle: error?.message
    });
  }
});
// ============================================================
// SERVIDOR
// ============================================================

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});

