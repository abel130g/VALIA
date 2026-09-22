import express from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { extraerInformacion } from "./service/extractor";

const app = express();

app.use(express.static('public'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024 // 15 MB para aguantar los PDFs de planillas
  },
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
      cb(new Error("Formato de archivo no permitido"));
    }
  }
});

app.get("/test", (req, res) => {
  res.json({
    mensaje: "API funcionando correctamente"
  });
});

app.post("/api/planillas", (req, res) => {
  upload.single("archivo")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ exitoso: false, mensaje: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ exitoso: false, mensaje: "No se recibió ningún archivo" });
    }

    try {
      // 1. Extraemos el contenido REAL del archivo
      const resultadoExtraccion = await extraerInformacion(
        req.file.buffer, 
        req.file.originalname
      );

      let hojaDatos: any[][] = [];

      // 2. Estructuramos según el archivo
      if (resultadoExtraccion.tipo === "excel" && resultadoExtraccion.hojas?.[0]?.filas) {
        hojaDatos = [
          ["ARCHIVO EXCEL/CSV PROCESADO"],
          ["Nombre:", req.file.originalname],
          [],
          ["--- DATOS ---"],
          ...resultadoExtraccion.hojas[0].filas
        ];
      } else if (resultadoExtraccion.tipo === "pdf" && resultadoExtraccion.texto) {
        // Dividimos el texto real extraído en líneas
        const lineasTexto = resultadoExtraccion.texto.split("\n").filter(l => l.trim().length > 0);
        
        hojaDatos = [
          ["EXTRACCIÓN DE DOCUMENTO PDF"],
          ["Archivo:", req.file.originalname],
          ["Líneas extraídas:", lineasTexto.length],
          [],
          ["No.", "CONTENIDO EXTRAÍDO"],
        ];

        // Añadimos cada línea del PDF a una fila del Excel
        lineasTexto.forEach((linea, index) => {
          // Limpiamos retornos de carro
          hojaDatos.push([index + 1, linea.replace(/\r/g, '')]); 
        });
      } else {
        hojaDatos = [["Error", "No se pudo extraer el contenido"]];
      }
      
      // 3. Generamos y devolvemos el Excel
      const nuevaHoja = XLSX.utils.aoa_to_sheet(hojaDatos);
      const nuevoLibro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(nuevoLibro, nuevaHoja, "Datos_Extraidos");

      const bufferExcel = XLSX.write(nuevoLibro, { type: "buffer", bookType: "xlsx" });

      res.setHeader("Content-Disposition", `attachment; filename=Extraccion_${req.file.originalname}.xlsx`);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      
      return res.status(200).send(bufferExcel);

    } catch (error: any) {
      return res.status(500).json({
        exitoso: false,
        mensaje: "Error interno procesando el archivo",
        detalle: error.message
      });
    }
  });
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});