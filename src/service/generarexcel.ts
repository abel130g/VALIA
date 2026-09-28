import * as fs from "fs";
import * as path from "path";
import * as XLSX from "xlsx";

import { EmpleadoSIPE } from "./normalizador";

// ============================================================
// CONVERTIR null → 0
// ============================================================

function valorNumerico(valor: number | string | null): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor !== "number" || !Number.isFinite(valor)) throw new Error("No se puede exportar un monto inválido.");
  return valor;
}

// ============================================================
// GENERAR EXCEL SIPE (SIN HOJA DE OBSERVACIONES)
// ============================================================

export function generarExcelSIPE(
  empleados: EmpleadoSIPE[]
): Buffer {
  const filas = empleados.map((empleado) => ({
    "Tipo de Documento": empleado.tipoDocumento,
    "Número de Documento": empleado.numeroDocumento,
    "Número de Seguro Social": empleado.numeroSeguroSocial,
    "Nombre": empleado.nombre,
    "Apellido": empleado.apellido,

    "Sueldo": valorNumerico(empleado.sueldo),
    "Horas Extras": valorNumerico(empleado.horasExtras),
    "Impuesto Sobre Renta": valorNumerico(empleado.impuestoSobreRenta),
    "Décimo Tercer Mes": valorNumerico(empleado.decimoTercerMes),
    "Vacaciones": valorNumerico(empleado.vacaciones),
    "Comisiones": valorNumerico(empleado.comisiones),
    "Bonificaciones": valorNumerico(empleado.bonificaciones),
    "Combustible": valorNumerico(empleado.combustible),
    "Dieta": valorNumerico(empleado.dieta),
    "Salario en Especie": valorNumerico(empleado.salarioEnEspecie),
    "Viáticos": valorNumerico(empleado.viaticos),
    "Gasto de Representación": valorNumerico(empleado.gastoRepresentacion),
    "Impuesto Sobre Renta Gasto Representación":
      valorNumerico(empleado.impuestoSobreRentaGastoRepresentacion),
    "Décimo Tercer Mes Gasto Representación":
      valorNumerico(empleado.decimoTercerMesGastoRepresentacion),
    "Primas de Producción": valorNumerico(empleado.primasProduccion),
    "Dividendo": valorNumerico(empleado.dividendo),
    "Participación Beneficio Ingresos":
      valorNumerico(empleado.participacionBeneficioIngresos),
    "Gratificación Aguinaldo":
      valorNumerico(empleado.gratificacionAguinaldo),
    "Preaviso": valorNumerico(empleado.preaviso),
    "Indemnización": valorNumerico(empleado.indemnizacion)
  }));

  const worksheet = XLSX.utils.json_to_sheet(filas);
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    "Planilla SIPE"
  );

  return XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx"
  });
}

// ============================================================
// GUARDAR EN DISCO (opcional)
// ============================================================

export function guardarPlanillaSIPE(
  empleados: EmpleadoSIPE[],
  nombreEmpresa: string,
  anio: number,
  mes: string
) {
  try {
    const buffer = generarExcelSIPE(empleados);

    const nombreArchivo = `planilla_sipe_${nombreEmpresa}_${anio}_${mes}.xlsx`;
    const rutaDestino = path.join(process.cwd(), nombreArchivo);

    fs.writeFileSync(rutaDestino, buffer);

    console.log(`[VALIA] Planilla guardada: ${rutaDestino}`);
  } catch (error: any) {
    if (error.code === "EBUSY") {
      console.error(
        "[VALIA] El archivo está abierto en otra aplicación."
      );
    } else {
      console.error("[VALIA] Error inesperado:", error.message);
    }
  }
}