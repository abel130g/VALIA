import "dotenv/config";
import { pool } from "../db/pool";
import { ejecutarMantenimiento } from "../service/mantenimiento";

// Uso: npm run limpieza            → dry-run: informa los originales huérfanos (no borra archivos);
//      siempre purga intentos_login antiguos (contadores, no evidencia)
//      npm run limpieza -- --aplicar → borra huérfanos viejos y purga intentos antiguos
async function main() {
  const aplicar = process.argv.includes("--aplicar");
  const r = await ejecutarMantenimiento({ aplicar });
  console.log(JSON.stringify({ modo: aplicar ? "aplicar" : "dry-run", ...r }, null, 2));
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => pool.end());
