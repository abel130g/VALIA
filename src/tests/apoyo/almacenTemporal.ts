import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import * as path from "path";

// Carpeta temporal para los originales de las pruebas, en lugar de storage/.
// huella.ts calcula su carpeta al importarse: este módulo tiene que importarse
// ANTES que cualquier módulo que cargue huella.ts (primer import del archivo de prueba).
export const STORAGE = mkdtempSync(path.join(tmpdir(), "valia-prueba-"));
process.env.STORAGE_DIR = STORAGE;
