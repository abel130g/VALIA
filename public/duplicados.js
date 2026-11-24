/**
 * VALIA · Duplicidad y período declarado en la carga (Sprint 9)
 * Reglas puras (sin DOM ni red). Solo orientan: quien decide es el backend.
 */
(function (global) {
  'use strict';

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const ACTIVAS = new Set(['pendiente', 'corregida', 'completada']);

  /** "2026-11" → "noviembre de 2026"; otro formato → "". */
  function periodoLegible(valor) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(valor || ''));
    return m ? `${MESES[Number(m[2]) - 1]} de ${m[1]}` : '';
  }

  /**
   * mismoNombre: la que el backend reemplazaría hoy (buscarPlanillaReemplazable).
   * mismoPeriodo: otra planilla activa del mismo período y tipo, aunque el archivo se llame distinto.
   */
  function buscarCoincidencias(lista, { nombre, periodo, tipo }) {
    const activas = (Array.isArray(lista) ? lista : [])
      .filter(p => p && ACTIVAS.has(p.estado))
      .sort((a, b) => String(b.fechaCarga || '').localeCompare(String(a.fechaCarga || '')));
    const clave = String(nombre || '').toLowerCase();
    const mismoNombre = activas.find(p => String(p.nombreArchivo || '').toLowerCase() === clave) || null;
    const mismoPeriodo = periodo && tipo !== 'COMPLEMENTARIA'
      ? activas.find(p => p !== mismoNombre && p.periodo === periodo && p.tipoPlanilla !== 'COMPLEMENTARIA') || null
      : null;
    return { mismoNombre, mismoPeriodo };
  }

  /** 409 de duplicidad → { clase, existente, puedeReemplazar }; null si es otro conflicto. */
  function interpretar409(data) {
    const clase = data && { ARCHIVO_IDENTICO: 'identico', POSIBLE_DUPLICADO: 'posible' }[data.codigo];
    if (!clase) return null;
    const e = data.planillaExistente;
    const existente = e && typeof e.id === 'string' ? e : null;
    return { clase, existente, puedeReemplazar: clase === 'posible' && !!existente };
  }

  /** Nombre para mostrar: nunca el código interno SIN_EMPRESA. */
  function nombreEmpresa(nombre) {
    return nombre === 'SIN_EMPRESA' ? 'Empresa no identificada' : nombre;
  }

  const api = { MESES, periodoLegible, buscarCoincidencias, interpretar409, nombreEmpresa };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ValiaDuplicados = api;
})(typeof window !== 'undefined' ? window : globalThis);
