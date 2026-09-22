import express from "express";
import multer from "multer";

const app = express();

app.use(express.json());

// Configuración para recibir archivos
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
app.post("/api/planillas", upload.single("archivo"), (req, res) => {

  if (!req.file) {
    return res.status(400).json({
      mensaje: "No se recibió ningún archivo"
    });
  }

  res.status(200).json({
    mensaje: "Planilla recibida correctamente",
    archivo: req.file.originalname,
    tamaño: req.file.size
  });
});

const PORT = 3000;

app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});