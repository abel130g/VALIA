import * as fs from "fs";
import * as path from "path";
import * as XLSX from "xlsx";

import { EmpleadoSIPE } from "./normalizador";
import { VerificacionCalculo } from "./calculosCSS";

// ============================================================
// CONVERTIR null → 0
// ============================================================

function valorNumerico(valor: number | string | null): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor !== "number" || !Number.isFinite(valor)) throw new Error("No se puede exportar un monto inválido.");
  return valor;
}

/**
 * Escape de inyección de fórmulas (CSV/Excel injection).
 *
 * Si una celda de texto empieza con = + - @ (o tab/retorno),
 * Excel la interpreta como fórmula al abrir el archivo. Un
 * nombre como =cmd|'/C calc' podría ejecutar código en la
 * máquina de quien abra el Excel. La validación de texto ya
 * bloquea estos valores, pero aquí se neutralizan de nuevo
 * (defensa en profundidad) anteponiendo un apóstrofo.
 */
function textoSeguro(valor: string): string {
  return /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
}

// ============================================================
// GENERAR EXCEL SIPE (SIN HOJA DE OBSERVACIONES)
// ============================================================

export function generarExcelSIPE(
  empleados: EmpleadoSIPE[],
  verificaciones?: VerificacionCalculo[]
): Buffer {
  const filas = empleados.map((empleado) => ({
    "Tipo de Documento": textoSeguro(empleado.tipoDocumento),
    "Número de Documento": textoSeguro(empleado.numeroDocumento),
    "Número de Seguro Social": textoSeguro(empleado.numeroSeguroSocial),
    "Nombre": textoSeguro(empleado.nombre),
    "Apellido": textoSeguro(empleado.apellido),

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

  // La hoja "Planilla SIPE" se deja EXACTAMENTE igual (es la que
  // se carga en SIPE). El resultado de la verificación de cuotas
  // va en una hoja aparte para no alterar ese formato.
  if (verificaciones && verificaciones.length > 0) {
    XLSX.utils.book_append_sheet(
      workbook,
      hojaValidacionCSS(empleados, verificaciones),
      "Validación CSS"
    );
  }

  return XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx"
  });
}

// ============================================================
// HOJA DE VALIDACIÓN CSS
// ============================================================

function hojaValidacionCSS(
  empleados: EmpleadoSIPE[],
  verificaciones: VerificacionCalculo[]
): XLSX.WorkSheet {
  const filas = verificaciones.map((v, i) => {
    const empleado = empleados[i];
    const ss = v.conceptos.find((c) => c.concepto === "seguroSocial");
    const se = v.conceptos.find((c) => c.concepto === "seguroEducativo");

    return {
      "Fila": v.fila,
      "Número de Documento": empleado?.numeroDocumento ?? "",
      "Nombre": `${empleado?.nombre ?? ""} ${empleado?.apellido ?? ""}`.trim(),
      "Base Cotizable": v.baseCotizable,
      "S.S. Declarado": ss?.declarado ?? null,
      "S.S. Calculado (9.75%)": ss?.calculado ?? null,
      "S.S. Diferencia": ss?.diferencia ?? null,
      "S.E. Declarado": se?.declarado ?? null,
      "S.E. Calculado (1.25%)": se?.calculado ?? null,
      "S.E. Diferencia": se?.diferencia ?? null,
      "Estado": v.estado,
      "Detalle": v.mensajes.join(" ")
    };
  });

  return XLSX.utils.json_to_sheet(filas);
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