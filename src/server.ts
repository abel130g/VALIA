import express from "express";

const app = express();

app.use(express.json());

app.get("/test", (req, res) => {
  res.json({
    mensaje: "API funcionando correctamente"
  });
});

const PORT = 3000;

app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});