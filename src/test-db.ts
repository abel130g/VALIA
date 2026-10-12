import { pool, probarConexion } from "./db/pool";

probarConexion()
  .catch((error) => {
    console.error("No se pudo conectar a PostgreSQL:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
