/**
 * VALIA · Exportación de reportes en CSV (HU-11, Sprint 7)
 *
 * El backend no tiene endpoint de exportación: el auditor descarga lo que ya
 * ve en pantalla (las planillas filtradas) y el archivo se arma en el navegador.
 *
 * Formato:
 *  - UTF-8 con BOM (Excel reconoce los acentos), separador coma, fin de línea CRLF.
 *  - Todos los campos entre comillas; las comillas internas se duplican (RFC 4180).
 *  - Inyección de fórmulas (CSV injection): una celda que empieza por = + - @,
 *    tabulador o retorno se antepone con un apóstrofo para que la hoja de cálculo
 *    la trate como texto.
 *
 * Módulo puro (sin DOM salvo `descargar`) y exportable a Node para pruebas
 * (src/tests/frontendS7.test.ts).
 */
(function (global) {
  'use strict';

  const BOM = '﻿';
  const INICIO_PELIGROSO = /^[=+\-@\t\r]/;

  /** Texto seguro para una celda: neutraliza fórmulas y escapa comillas. */
  function celda(valor) {
    let t = valor === null || valor === undefined ? '' : String(valor);
    if (INICIO_PELIGROSO.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  }

  /**
   * @param {Array<{titulo: string, valor: (fila: object) => unknown}>} columnas
   * @param {Array<object>} filas
   * @returns {string} contenido del CSV, con BOM.
   */
  function csv(columnas, filas) {
    const lineas = [columnas.map(c => celda(c.titulo)).join(',')];
    for (const fila of filas) lineas.push(columnas.map(c => celda(c.valor(fila))).join(','));
    return BOM + lineas.join('\r\n') + '\r\n';
  }

  /** "AAAA-MM-DD HH:MM" en la hora local del navegador; '' si la fecha no es válida. */
  function fechaHora(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const dos = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
  }

  /** Descarga el texto como archivo con un enlace temporal (Blob + URL de objeto). */
  function descargar(contenido, nombre) {
    const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  const api = { csv, celda, fechaHora, descargar, BOM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ValiaExportar = api;
})(typeof window !== 'undefined' ? window : globalThis);
