/**
 * VALIA · Tema claro / oscuro / según el sistema
 *
 * Se carga en <head> sin "defer" para fijar <html data-tema> antes del primer
 * pintado (evita el destello del tema equivocado). Sin dependencias.
 * Debe ir DESPUÉS de las hojas de estilo: si se ejecuta antes, el navegador
 * resuelve la transición entre páginas sin haber leído @view-transition y la cancela.
 * La preferencia vive en localStorage; sin almacenamiento sigue al sistema.
 */
(function (global) {
  'use strict';

  var CLAVE = 'valia:tema';
  var OPCIONES = [
    { valor: 'claro', texto: 'Claro', icono: 'sol' },
    { valor: 'oscuro', texto: 'Oscuro', icono: 'luna' },
    { valor: 'sistema', texto: 'Sistema', icono: 'monitor' }
  ];
  var COLOR_BARRA = { claro: '#0a2740', oscuro: '#090f17' };
  var raiz = document.documentElement;
  var consulta = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;

  function preferencia() {
    try {
      var v = global.localStorage.getItem(CLAVE);
      return v === 'claro' || v === 'oscuro' ? v : 'sistema';
    } catch (e) {
      return 'sistema';
    }
  }

  function efectivo(pref) {
    if (pref === 'claro' || pref === 'oscuro') return pref;
    return consulta && consulta.matches ? 'oscuro' : 'claro';
  }

  function aplicar() {
    var pref = preferencia();
    var tema = efectivo(pref);
    raiz.dataset.tema = tema;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', COLOR_BARRA[tema]);

    var botones = document.querySelectorAll('.tema-opcion');
    for (var i = 0; i < botones.length; i++) {
      botones[i].setAttribute('aria-pressed', String(botones[i].dataset.tema === pref));
    }
  }

  function fijar(pref) {
    try {
      if (pref === 'sistema') global.localStorage.removeItem(CLAVE);
      else global.localStorage.setItem(CLAVE, pref);
    } catch (e) { /* sin almacenamiento: el cambio vale solo para esta página */ }

    var sinMovimiento = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cambia = efectivo(pref) !== raiz.dataset.tema;

    if (!cambia || sinMovimiento || typeof document.startViewTransition !== 'function') {
      aplicar();
      return;
    }

    // Fundido corto de toda la página: el cambio de tema no debe "saltar".
    raiz.classList.add('vt-tema');
    var quitar = function () { raiz.classList.remove('vt-tema'); };
    // Red de seguridad: en una pestaña en segundo plano la transición puede no arrancar.
    global.setTimeout(function () { aplicar(); quitar(); }, 700);
    try {
      document.startViewTransition(aplicar).finished.then(quitar, quitar);
    } catch (e) {
      quitar();
      aplicar();
    }
  }

  function nodoIcono(nombre) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'icono');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var use = document.createElementNS(NS, 'use');
    use.setAttribute('href', 'assets/icons.svg#' + nombre);
    svg.appendChild(use);
    return svg;
  }

  /** Construye el selector de tres opciones dentro de `contenedor`. */
  function montar(contenedor) {
    if (!contenedor || contenedor.dataset.montado) return;
    contenedor.dataset.montado = '1';
    contenedor.classList.add('tema-selector');
    contenedor.setAttribute('role', 'group');
    contenedor.setAttribute('aria-label', 'Tema de la interfaz');

    var pref = preferencia();
    OPCIONES.forEach(function (op) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tema-opcion';
      b.dataset.tema = op.valor;
      b.title = op.valor === 'sistema' ? 'Seguir el tema del sistema' : 'Tema ' + op.texto.toLowerCase();
      b.setAttribute('aria-pressed', String(op.valor === pref));
      b.appendChild(nodoIcono(op.icono));
      var etiqueta = document.createElement('span');
      etiqueta.textContent = op.texto;
      b.appendChild(etiqueta);
      b.addEventListener('click', function () { fijar(op.valor); });
      contenedor.appendChild(b);
    });
  }

  function montarTodos() {
    var huecos = document.querySelectorAll('[data-selector-tema]');
    for (var i = 0; i < huecos.length; i++) montar(huecos[i]);
  }

  aplicar();

  // La transición entre páginas es decorativa. Si el navegador la cancela (redirección,
  // pestaña en segundo plano) no debe quedar un error en consola. Se registra aquí y no
  // en ui.js porque "pagereveal" puede dispararse antes de los scripts con "defer".
  function callarTransicion(e) {
    var vt = e.viewTransition;
    if (!vt) return;
    var nada = function () {};
    vt.ready.catch(nada);
    vt.finished.catch(nada);
    if (vt.updateCallbackDone) vt.updateCallbackDone.catch(nada);
  }
  global.addEventListener('pagereveal', callarTransicion);
  global.addEventListener('pageswap', callarTransicion);

  if (consulta && consulta.addEventListener) consulta.addEventListener('change', aplicar);
  global.addEventListener('storage', function (e) { if (e.key === CLAVE) aplicar(); });
  // Al volver con el botón Atrás la página sale de caché con el tema anterior.
  global.addEventListener('pageshow', aplicar);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarTodos);
  else montarTodos();

  global.ValiaTema = { preferencia: preferencia, fijar: fijar, montar: montar, actual: function () { return raiz.dataset.tema; } };
})(window);
