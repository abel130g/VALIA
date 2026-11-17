/**
 * VALIA · Indicador de integridad (HU-08, Sprint 5)
 *
 * El frontend NO calcula el SHA-256 ni decide si el archivo fue alterado.
 * Solo muestra el resultado que confirma el backend en el campo `integridad`
 * de GET /api/planillas y GET /api/planillas/:id:
 *
 *   integridad: {
 *     estado: 'VERIFICADA' | 'ALTERADA',   // otros valores o ausencia => no se muestra nada
 *     verificadaEn: '2026-10-19T23:22:49Z' // opcional (ISO 8601)
 *   }
 *
 * Reglas de presentación:
 *  - Solo existen dos estados visibles: verificada (huellas coinciden) y
 *    alterada (ambas huellas existen pero no coinciden).
 *  - Si el backend no envía el campo (planillas antiguas sin huella, API aún sin
 *    desplegar, estado desconocido) no se muestra ningún indicador. Nunca se
 *    inventa un "verificada" por defecto.
 *  - Este indicador es independiente del estado de procesamiento
 *    (pendiente / corregida / completada / rechazada).
 */
(function (global) {
  'use strict';

  const TEXTOS = {
    verificada: {
      titulo: 'Integridad verificada',
      badge: 'Verificada',
      compacto: 'Integridad verificada',
      mensaje: 'El archivo coincide con la huella digital registrada originalmente. No se detectaron modificaciones.',
      clase: 'ok',
      rol: 'status'
    },
    alterada: {
      titulo: 'Alteración detectada',
      badge: 'Alerta',
      compacto: 'Alteración detectada',
      mensaje: 'El contenido actual no coincide con la huella digital original. La integridad del archivo no está garantizada y se requiere una revisión.',
      clase: 'alerta',
      rol: 'alert'
    }
  };

  const ESTADOS_API = {
    VERIFICADA: 'verificada',
    ALTERADA: 'alterada'
  };

  function escapar(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  /**
   * Convierte lo que envía la API en { estado, verificadaEn } o null.
   * Acepta el estado en cualquier combinación de mayúsculas/minúsculas.
   */
  function normalizar(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const clave = String(raw.estado ?? '').trim().toUpperCase();
    const estado = ESTADOS_API[clave];
    if (!estado) return null;

    let verificadaEn = null;
    if (raw.verificadaEn) {
      const d = new Date(raw.verificadaEn);
      if (!Number.isNaN(d.getTime())) verificadaEn = d.toISOString();
    }
    return { estado, verificadaEn };
  }

  function fechaLegible(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('es-PA', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function icono(estado, size) {
    const s = size || 22;
    if (estado === 'alterada') {
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z"></path><path d="M12 8v5"></path><path d="M12 16.5h.01"></path>
      </svg>`;
    }
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z"></path><path d="M8.5 12.2l2.5 2.5 4.5-5"></path>
    </svg>`;
  }

  // El auditor necesita distinguir "sin verificar" (el backend envía integridad: null
  // o el filtro SIN_VERIFICAR): se muestra neutro y solo si se pide. No es un tercer
  // resultado de la verificación, es la ausencia de uno.
  const SIN_VERIFICAR = {
    compacto: 'Sin verificar',
    mensaje: 'VALIA no tiene guardado un resultado de verificación de la huella para esta planilla.'
  };

  /**
   * Indicador compacto para cada tarjeta de "Mis planillas". '' si no aplica.
   * @param {object} [opciones] { sinVerificar: true } pinta un indicador neutro cuando no hay resultado.
   */
  function htmlCompacto(raw, opciones) {
    const i = normalizar(raw);
    if (!i) {
      if (!(opciones && opciones.sinVerificar)) return '';
      return `<span class="integridad-chip neutro" title="${escapar(SIN_VERIFICAR.mensaje)}">${icono('verificada', 13)}<span>${escapar(SIN_VERIFICAR.compacto)}</span></span>`;
    }
    const t = TEXTOS[i.estado];
    return `<span class="integridad-chip ${t.clase}" title="${escapar(t.mensaje)}">${icono(i.estado, 13)}<span>${escapar(t.compacto)}</span></span>`;
  }

  /** Tarjeta completa para el detalle de planilla. '' si no aplica. */
  function htmlTarjeta(raw) {
    const i = normalizar(raw);
    if (!i) return '';
    const t = TEXTOS[i.estado];
    const fecha = i.verificadaEn
      ? `<span class="integridad-fecha">Verificado el ${escapar(fechaLegible(i.verificadaEn))}</span>`
      : '';
    return `
      <div class="integridad-icono" aria-hidden="true">${icono(i.estado, 22)}</div>
      <div class="integridad-cuerpo">
        <div class="integridad-titulo-fila">
          <strong>${escapar(t.titulo)}</strong>
          <span class="integridad-badge ${t.clase}">${escapar(t.badge)}</span>
        </div>
        <p>${escapar(t.mensaje)}</p>
        ${fecha}
      </div>`;
  }

  function esAlterada(raw) {
    const i = normalizar(raw);
    return !!i && i.estado === 'alterada';
  }

  function claseTarjeta(raw) {
    const i = normalizar(raw);
    return i ? TEXTOS[i.estado].clase : '';
  }

  function rolTarjeta(raw) {
    const i = normalizar(raw);
    return i ? TEXTOS[i.estado].rol : '';
  }

  /** Clave para filtros y exportación: 'verificada' | 'alterada' | 'sin_verificar'. */
  function clave(raw) {
    const i = normalizar(raw);
    return i ? i.estado : 'sin_verificar';
  }

  /** Texto corto para listas y exportación. */
  function etiqueta(raw) {
    const i = normalizar(raw);
    if (!i) return SIN_VERIFICAR.compacto;
    return i.estado === 'alterada' ? 'Alterada' : 'Verificada';
  }

  const api = { normalizar, htmlCompacto, htmlTarjeta, esAlterada, claseTarjeta, rolTarjeta, clave, etiqueta, TEXTOS, SIN_VERIFICAR };

  if (typeof module !== 'undefined' && module.exports) module.exports = api; // pruebas en Node
  global.ValiaIntegridad = api;
})(typeof window !== 'undefined' ? window : globalThis);
