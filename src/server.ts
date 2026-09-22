import express from "express";
import multer from "multer";

const app = express();

app.use(express.static('public'));

// Configuración para recibir archivos
const upload = multer({
  storage: multer.diskStorage({
    destination: "uploads/",
    filename: (req, file, cb) => {
      cb(null, Date.now() + "-" + file.originalname);
    }
  }),
  limits: {
    fileSize: 5 * 1024 * 1024 // 5 MB máximo
  },
  fileFilter: (req, file, cb) => {
    const tiposPermitidos = [
      "text/csv",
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

// Endpoint de prueba
app.get("/test", (req, res) => {
  res.json({
    mensaje: "API funcionando correctamente"
  });
});

// Endpoint para recibir planillas
app.post("/api/planillas", (req, res) => {

  upload.single("archivo")(req, res, (err) => {

    // Error de Multer
    if (err) {
      return res.status(400).json({
        exitoso: false,
        mensaje: err.message
      });
    }

    // No se recibió archivo
    if (!req.file) {
      return res.status(400).json({
        exitoso: false,
        mensaje: "No se recibió ningún archivo"
      });
    }

    // Archivo recibido correctamente
    res.status(200).json({
      exitoso: true,
      mensaje: "Planilla recibida correctamente",
      archivo: req.file.originalname,
      tamaño: req.file.size
    });
  });
});

const PORT = 3000;

app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});