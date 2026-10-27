/**
 * VALIA · Mensajes seguros para el usuario (Sprint 6 · Elbis, PO + Frontend)
 *
 * Objetivo: que el empleador siempre reciba un mensaje claro y accionable, y que
 * la interfaz NUNCA muestre detalles internos del servidor (trazas, SQL, rutas,
 * nombres de tablas, mensajes de excepción) aunque el backend los envíe por error.
 *
 * Reglas:
 *  - 5xx → mensaje genérico. Nunca se repite el texto del servidor.
 *  - 4xx → se usa el mensaje del backend solo si "parece seguro"; si no, uno genérico
 *    según el código HTTP.
 *  - Errores de red / timeout → mensaje de conexión.
 *
 * El módulo es puro (sin DOM salvo `descargar`) y se exporta también para Node,
 * así las reglas quedan cubiertas por pruebas automatizadas (src/tests/frontendS6.test.ts).
 */
(function (global) {
  'use strict';

  const GENERICOS = {
    400: 'No pudimos completar la acción con los datos enviados. Revisa la información e inténtalo de nuevo.',
    401: 'Tu sesión expiró. Inicia sesión nuevamente para continuar.',
    403: 'Tu usuario no tiene permiso para realizar esta acción.',
    404: 'No encontramos la planilla solicitada. Puede que haya sido eliminada o reemplazada por una versión nueva.',
    409: 'La acción no se puede completar por el estado actual de la planilla.',
    413: 'El archivo supera el tamaño máximo permitido (15 MB).',
    422: 'La planilla requiere revisión antes de continuar.',
    429: 'Se hicieron demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.',
    500: 'Ocurrió un problema inesperado. Tus datos no se modificaron; inténtalo de nuevo en unos minutos.',
    503: 'El servicio no está disponible en este momento. Inténtalo de nuevo en unos minutos.',
    red: 'No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.',
    timeout: 'VALIA tardó demasiado en responder. No reenvíes todavía: revisa el historial para confirmar si la acción se completó.'
  };

  // Señales de que un texto contiene detalles internos y no debe llegar al usuario.
  const PATRONES_INTERNOS = [
    /\bat\s+\S+\s*\(/i,                    // trazas de pila: "at fn (archivo.js:10:5)"
    /\.(ts|js|mjs|cjs)(:\d+)?/i,            // nombres de archivo de código
    /(^|[\s"'(])\/(home|usr|var|app|src|opt|tmp|mnt|srv)\//i, // rutas absolutas Unix
    /[a-z]:\\[\w\\]/i,                      // rutas Windows
    /\b(select|insert|update|delete)\b.+\b(from|into|set|where)\b/i, // SQL
    /\b(relation|column|constraint|syntax error|violates|duplicate key|foreign key)\b/i, // errores PostgreSQL
    /\bvalia\.[a-z_]+/i,                    // esquema.tabla
    /\b(ECONNREFUSED|ETIMEDOUT|ENOENT|EACCES|ER_\w+)\b/,
    /\b(TypeError|ReferenceError|SyntaxError|RangeError)\b/,
    /\bundefined\b|\bnull\b/,
    /\bstack\b|\bexception\b/i,
    /^error\s*:/i                           // "Error: <mensaje de excepción>"
  ];

  function pareceSeguro(texto) {
    if (typeof texto !== 'string') return false;
    const t = texto.trim();
    if (!t || t.length > 240) return false;
    return !PATRONES_INTERNOS.some(re => re.test(t));
  }

  /**
   * Devuelve el texto que verá el usuario.
   * @param {number|string} status  Código HTTP, o 'red' / 'timeout'.
   * @param {object|null}   data    Cuerpo JSON de la respuesta (si lo hay).
   */
  function mensajeSeguro(status, data) {
    if (status === 'red' || status === 'timeout') return GENERICOS[status];
    const codigo = Number(status);
    if (!Number.isFinite(codigo) || codigo >= 500) {
      return codigo === 503 ? GENERICOS[503] : GENERICOS[500];
    }
    const delServidor = data && typeof data === 'object' ? data.mensaje : undefined;
    // 401/403 siempre con texto propio: no se revela por qué falló la sesión.
    if (codigo === 401 || codigo === 403) return GENERICOS[codigo];
    if (pareceSeguro(delServidor)) return delServidor.trim();
    return GENERICOS[codigo] || GENERICOS[400];
  }

  /** Clasifica un error capturado en fetch (red, timeout o HTTP). */
  function desdeExcepcion(err) {
    if (err && err.name === 'AbortError') return GENERICOS.timeout;
    if (err && typeof err.valiaMensaje === 'string') return err.valiaMensaje;
    return GENERICOS.red;
  }

  /** Lanza un Error con mensaje seguro a partir de una respuesta no OK. */
  async function errorDeRespuesta(res) {
    const data = await res.json().catch(() => null);
    const e = new Error(mensajeSeguro(res.status, data));
    e.valiaMensaje = e.message;
    e.status = res.status;
    e.codigo = data && data.codigo;
    e.data = data;
    return e;
  }

  /**
   * Descarga un archivo con fetch (en vez de navegar a la URL). Así, si el backend
   * responde 400/409, el usuario ve un mensaje claro en lugar de un JSON en pantalla.
   */
  async function descargar(url, nombrePorDefecto) {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw await errorDeRespuesta(res);
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const m = disp.match(/filename="?([^"]+)"?/i);
    const nombre = m ? m[1] : (nombrePorDefecto || 'VALIA.xlsx');
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return nombre;
  }

  const api = { mensajeSeguro, pareceSeguro, desdeExcepcion, errorDeRespuesta, descargar, GENERICOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ValiaMensajes = api;
})(typeof window !== 'undefined' ? window : globalThis);
