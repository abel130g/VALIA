/**
 * VALIA · Cliente de API común (Sprint 8)
 *
 * Único punto donde se decora `fetch` para hablar con /api:
 *  - mismas credenciales (cookie de sesión) y misma respuesta que `fetch`;
 *  - protección CSRF tolerante: si el servidor entregó un `csrfToken` (en /api/auth/me o en
 *    /api/auth/csrf) se envía en `X-CSRF-Token` con toda petición que no sea de lectura.
 *    Si el backend no lo implementa (hoy), no se envía nada y nada falla;
 *  - ante `403 { codigo: "CSRF_INVALIDO" }` pide un token nuevo UNA vez y reintenta la petición;
 *  - `mensajeDe` extrae el `mensaje` que manda el servidor (los 403 y 409 de la gestión de usuarios
 *    explican la regla de negocio y deben mostrarse tal cual, si no traen detalles internos).
 *
 * Se carga ANTES de auth.js: auth.js envuelve este `fetch` para tratar 401 y 403.
 * El módulo es puro salvo `fetch`, y se exporta también para Node (pruebas estáticas).
 */
(function (global) {
  'use strict';

  const CABECERA = 'X-CSRF-Token';
  const RUTA_CSRF = '/api/auth/csrf';
  const LECTURA = new Set(['GET', 'HEAD', 'OPTIONS']);

  let token = null;
  let renovando = null;

  /** ¿La petición va a la API de VALIA (mismo origen, ruta /api/)? */
  function esApi(entrada) {
    try {
      const url = new URL(typeof entrada === 'string' ? entrada : entrada.url, global.location.href);
      return url.origin === global.location.origin && url.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  }

  function metodoDe(entrada, init) {
    return String((init && init.method) || (entrada && entrada.method) || 'GET').toUpperCase();
  }

  function fijarToken(valor) {
    token = typeof valor === 'string' && valor ? valor : null;
  }

  function obtenerToken() {
    return token;
  }

  const fetchBase = global.fetch ? global.fetch.bind(global) : null;

  /** Pide un token nuevo. Devuelve null si el backend no ofrece la ruta (404) o falla. */
  function renovarToken() {
    if (renovando) return renovando;
    renovando = fetchBase(RUTA_CSRF, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(res => (res.ok ? res.json() : null))
      .then(datos => {
        fijarToken(datos && datos.csrfToken);
        return token;
      })
      .catch(() => null)
      .finally(() => { renovando = null; });
    return renovando;
  }

  function conCabecera(init) {
    const siguiente = { ...(init || {}) };
    const cabeceras = new Headers(siguiente.headers || {});
    cabeceras.set(CABECERA, token);
    siguiente.headers = cabeceras;
    return siguiente;
  }

  async function esCsrfInvalido(res) {
    if (res.status !== 403) return false;
    const datos = await res.clone().json().catch(() => null);
    return !!datos && datos.codigo === 'CSRF_INVALIDO';
  }

  async function fetchApi(entrada, init) {
    if (!esApi(entrada)) return fetchBase(entrada, init);

    const escritura = !LECTURA.has(metodoDe(entrada, init));
    const peticion = escritura && token ? conCabecera(init) : init;
    const res = await fetchBase(entrada, peticion);

    // Un solo reintento, y solo si el cuerpo se puede reenviar (JSON o FormData, no flujos).
    if (escritura && await esCsrfInvalido(res)) {
      if (await renovarToken()) return fetchBase(entrada, conCabecera(init));
    }
    return res;
  }

  /** Mensaje del servidor si parece seguro (sin trazas, rutas ni SQL); si no, `respaldo`. */
  function mensajeDe(datos, respaldo) {
    const texto = datos && typeof datos === 'object' ? datos.mensaje : undefined;
    const seguro = global.ValiaMensajes && global.ValiaMensajes.pareceSeguro
      ? global.ValiaMensajes.pareceSeguro(texto)
      : typeof texto === 'string' && texto.trim().length > 0 && texto.length <= 240;
    return seguro ? texto.trim() : respaldo;
  }

  const api = { fijarToken, obtenerToken, renovarToken, mensajeDe, esApi, CABECERA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (fetchBase && typeof window !== 'undefined') {
    global.fetch = fetchApi;
    global.ValiaApi = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
