import { promises as fs } from "fs";
import * as path from "path";
import { pool } from "../db/pool";
import { esUuid } from "./huella";
import { purgarIntentosAntiguos } from "../repositories/seguridadRepository";

// PB-13, fase 4: retención y limpieza SEGURA.
//
// Política (propuesta; la revisa el autor):
//   * Evidencia intacta: nunca se borra un original que tenga una planilla en la BD
//     (sea cual sea su estado: completada, ALTERADA, pendiente…), ni nada de la bitácora
//     (eventos_planilla, eventos_sospechosos).
//   * Solo se limpia lo que no es evidencia:
//       a) archivos HUÉRFANOS de storage/originales/ (sin planilla en la BD) con más de
//          ORIGINALES_HUERFANOS_DIAS días (por defecto 7). Quedan por un unlink fallido
//          tras un COMMIT o por una caída entre guardar el archivo y la transacción.
//          Por defecto SOLO se informan (dry-run); se borran con LIMPIEZA_APLICAR=true
//          o con `npm run limpieza -- --aplicar`.
//       b) contadores de intentos_login sin actividad en INTENTOS_LOGIN_DIAS días (7).
//   * Solo se tocan archivos con nombre de UUID; cualquier otro se ignora.

const BASE = () => path.resolve(process.env.STORAGE_DIR || "storage", "originales");
const DIA_MS = 24 * 60 * 60 * 1000;

function diasDeEntorno(nombre: string, porDefecto: number): number {
  const n = Number(process.env[nombre]);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : porDefecto;
}

export interface ResultadoHuerfanos {
  dryRun: boolean;
  revisados: number;
  /** Huérfanos viejos: los que se borran (o se borrarían en dry-run). */
  candidatos: string[];
  borrados: string[];
}

/** Archivos de originales/ sin planilla en la BD y más viejos que `dias` días. Idempotente. */
export async function limpiarOriginalesHuerfanos(
  opciones: { dias?: number; dryRun?: boolean; ahora?: number } = {}
): Promise<ResultadoHuerfanos> {
  const dias = opciones.dias ?? diasDeEntorno("ORIGINALES_HUERFANOS_DIAS", 7);
  const dryRun = opciones.dryRun ?? true;
  const limite = (opciones.ahora ?? Date.now()) - dias * DIA_MS;
  const resultado: ResultadoHuerfanos = { dryRun, revisados: 0, candidatos: [], borrados: [] };

  let nombres: string[];
  try {
    nombres = await fs.readdir(BASE());
  } catch (e: any) {
    if (e.code === "ENOENT") return resultado; // aún no hay originales
    throw e;
  }

  for (const nombre of nombres.filter(esUuid)) {
    resultado.revisados++;
    const ruta = path.join(BASE(), nombre);
    const stat = await fs.stat(ruta).catch(() => null);
    if (!stat || !stat.isFile() || stat.mtimeMs > limite) continue;

    // Evidencia: si cualquier planilla lo referencia, no se toca.
    const r = await pool.query(
      `SELECT 1 FROM valia.planillas
        WHERE id::text = $1 OR ruta_archivo = $2 OR ruta_archivo = $3 LIMIT 1`,
      [nombre.toLowerCase(), `originales/${nombre}`, nombre]
    );
    if ((r.rowCount ?? 0) > 0) continue;

    resultado.candidatos.push(nombre);
    if (!dryRun) {
      await fs.unlink(ruta).catch((e: any) => {
        if (e?.code !== "ENOENT") throw e;
      });
      resultado.borrados.push(nombre);
    }
  }
  return resultado;
}

export interface ResultadoMantenimiento {
  intentosPurgados: number | null;
  huerfanos: ResultadoHuerfanos | null;
}

/** Una pasada de mantenimiento. Cada parte falla por separado y nunca lanza. */
export async function ejecutarMantenimiento(
  opciones: { aplicar?: boolean } = {}
): Promise<ResultadoMantenimiento> {
  const aplicar = opciones.aplicar ?? process.env.LIMPIEZA_APLICAR === "true";
  const salida: ResultadoMantenimiento = { intentosPurgados: null, huerfanos: null };
  try {
    salida.intentosPurgados = await purgarIntentosAntiguos(diasDeEntorno("INTENTOS_LOGIN_DIAS", 7));
  } catch (e) {
    console.error("[VALIA] Mantenimiento: no se pudieron purgar intentos de acceso:", e);
  }
  try {
    salida.huerfanos = await limpiarOriginalesHuerfanos({ dryRun: !aplicar });
    const h = salida.huerfanos;
    if (h.candidatos.length > 0) {
      console.log(
        `[VALIA] Mantenimiento: ${h.candidatos.length} original(es) huérfano(s) ` +
          (h.dryRun ? "(solo informe; LIMPIEZA_APLICAR=true para borrar)" : `borrado(s): ${h.borrados.length}`)
      );
    }
  } catch (e) {
    console.error("[VALIA] Mantenimiento: no se pudieron revisar los originales huérfanos:", e);
  }
  return salida;
}

/**
 * Programa el mantenimiento: una pasada al minuto de arrancar y luego cada 24 h.
 * Los temporizadores son `unref()`: no mantienen vivo el proceso ni retrasan las pruebas.
 */
export function iniciarMantenimiento(): void {
  if (process.env.MANTENIMIENTO === "off") return;
  const pasada = () => { void ejecutarMantenimiento(); };
  setTimeout(pasada, 60_000).unref();
  setInterval(pasada, DIA_MS).unref();
}
