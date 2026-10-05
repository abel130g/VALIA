import "dotenv/config";
import { pool } from "./db/pool";
import {
  crearPlanilla, guardarRegistros, cambiarEstado, obtenerPlanilla,
} from "./repositories/planillaRepository";

async function main() {
  const id = await crearPlanilla({
    organizacionId: process.env.DEV_ORGANIZACION_ID!,
    usuarioOrganizacionId: process.env.DEV_USUARIO_ORGANIZACION_ID!,
    nombreArchivo: "prueba.xlsx",
    formato: "xlsx",
  });
  await guardarRegistros(id, [
    { numeroFila: 1, nombreCompleto: "Juan Pérez", numeroDocumento: "8-123-4567",
      datosNormalizados: { sueldo: 1500 } },
  ]);
  await cambiarEstado(id, "PENDIENTE", process.env.DEV_USUARIO_ORGANIZACION_ID);
  console.log(await obtenerPlanilla(id));
}

main().finally(() => pool.end());