import * as fs from "fs";
import * as path from "path";
import * as XLSX from "xlsx";
import { EmpleadoSIPE } from "./normalizador";

export function generarExcelSIPE(empleados: EmpleadoSIPE[]): Buffer {
  const filas = empleados.map((empleado) => ({
    "Tipo de Documento": empleado.tipoDocumento,
    "Número de Documento": empleado.numeroDocumento,
    "Número de Seguro Social": empleado.numeroSeguroSocial,
    "Nombre": empleado.nombre,
    "Apellido": empleado.apellido,
    "Sueldo": empleado.sueldo,
    "Horas Extras": empleado.horasExtras,
    "Impuesto Sobre Renta": empleado.impuestoSobreRenta,
    "Décimo Tercer Mes": empleado.decimoTercerMes,
    "Vacaciones": empleado.vacaciones,
    "Comisiones": empleado.comisiones,
    "Bonificaciones": empleado.bonificaciones,
    "Combustible": empleado.combustible,
    "Dieta": empleado.dieta,
    "Salario en Especie": empleado.salarioEnEspecie,
    "Viáticos": empleado.viaticos,
    "Gasto de Representación": empleado.gastoRepresentacion,
    "Impuesto Sobre Renta Gasto Representación": empleado.impuestoSobreRentaGastoRepresentacion,
    "Décimo Tercer Mes Gasto Representación": empleado.decimoTercerMesGastoRepresentacion,
    "Primas de Producción": empleado.primasProduccion,
    "Dividendo": empleado.dividendo,
    "Participación Beneficio Ingresos": empleado.participacionBeneficioIngresos,
    "Gratificación Aguinaldo": empleado.gratificacionAguinaldo,
    "Preaviso": empleado.preaviso,
    "Indemnización": empleado.indemnizacion
  }));

  const worksheet = XLSX.utils.json_to_sheet(filas);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Planilla SIPE");

  return XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx"
  });
}

// Ejemplo de uso seguro para evitar el bloqueo EBUSY al guardar en disco:
export function guardarPlanillaSIPE(empleados: EmpleadoSIPE[], nombreEmpresa: string, anio: number, mes: string) {
  try {
    const buffer = generarExcelSIPE(empleados);
    
    // Nomenclatura dinámica recomendada para evitar conflictos de recursos bloqueados
    const nombreArchivo = `planilla_sipe_${nombreEmpresa}_${anio}_${mes}.xlsx`;
    const rutaDestino = path.join(process.cwd(), nombreArchivo);

    fs.writeFileSync(rutaDestino, buffer);
    console.log(`[VALIA] Planilla guardada exitosamente en: ${rutaDestino}`);
  } catch (error: any) {
    if (error.code === 'EBUSY') {
      console.error(`[VALIA Error]: El archivo está abierto en otra aplicación. Cierre Excel antes de reintentar.`);
    } else {
      console.error(`[VALIA Error inesperado]:`, error.message);
    }
  }
}