import { createHash, timingSafeEqual } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";

export type EstadoIntegridad = "VERIFICADA" | "ALTERADA";

const BASE = path.resolve(process.env.STORAGE_DIR || "storage", "originales");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (s: string) => UUID.test(s);

export function calcularSha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * VERIFICADA si coinciden, ALTERADA si ambas existen y difieren,
 * null si falta alguna (no hay con qué comparar).
 */
export function compararHuellas(
  esperada?: string | null,
  actual?: string | null
): EstadoIntegridad | null {
  if (!esperada || !actual) return null;
  const a = Buffer.from(esperada.trim().toLowerCase());
  const b = Buffer.from(actual.trim().toLowerCase());
  if (a.length !== b.length) return "ALTERADA";
  return timingSafeEqual(a, b) ? "VERIFICADA" : "ALTERADA";
}

// ------------------------------------------------------------
// Almacenamiento del archivo original
// El nombre en disco es siempre un UUID generado por el sistema,
// nunca el nombre que envía el usuario (evita path traversal).
// ------------------------------------------------------------
export async function guardarOriginal(id: string, buffer: Buffer): Promise<string> {
  if (!esUuid(id)) throw new Error("Identificador de planilla inválido.");
  await fs.mkdir(BASE, { recursive: true });
  await fs.writeFile(path.join(BASE, id), buffer, { flag: "wx", mode: 0o600 });
  return `originales/${id}`;
}

/** Devuelve el archivo, o null si ya no existe. */
export async function leerOriginal(ruta: string): Promise<Buffer | null> {
  const nombre = path.basename(ruta);
  if (!esUuid(nombre)) return null;
  try {
    return await fs.readFile(path.join(BASE, nombre));
  } catch (e: any) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/**
 * Borra el original del disco. Nunca lanza: se llama después de un COMMIT o al
 * limpiar tras un error, y ninguno de los dos debe fallar por esto. Si el archivo
 * ya no existe no dice nada; cualquier otro error se registra en consola.
 */
export async function eliminarOriginal(ruta: string): Promise<void> {
  const nombre = path.basename(ruta);
  if (!esUuid(nombre)) return;
  await fs.unlink(path.join(BASE, nombre)).catch((e: any) => {
    if (e?.code !== "ENOENT") {
      console.error(`[VALIA] No se pudo borrar el original ${nombre}:`, e);
    }
  });
}