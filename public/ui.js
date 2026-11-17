/**
 * VALIA · Utilidades de interfaz (Sprint 7)
 *
 * Sin dependencias. Reúne lo que antes estaba repartido o no existía:
 *  - iconos del sprite local (assets/icons.svg)
 *  - avisos flotantes (reemplazan .global-access-notice y los avisos por página)
 *  - diálogo de confirmación con <dialog> (reemplaza confirm() del navegador)
 *  - esqueletos de carga, conteo de cifras, burbuja de ayuda, copiar al portapapeles
 *  - ayudas de movimiento: View Transitions y prefers-reduced-motion
 *
 * Seguridad: todo texto que llega de fuera se escribe con textContent. No se usan
 * atributos style en HTML generado (solo CSSOM), para convivir con una CSP estricta.
 */
(function (global) {
  'use strict';

  const SPRITE = 'assets/icons.svg';
  const consultaReducido = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function reducido() {
    return !!(consultaReducido && consultaReducido.matches);
  }

  function escapar(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  /** HTML de un icono del sprite. `nombre` y `clase` son constantes del código, nunca datos. */
  function icono(nombre, clase) {
    return `<svg class="icono${clase ? ' ' + clase : ''}" aria-hidden="true" focusable="false"><use href="${SPRITE}#${nombre}"></use></svg>`;
  }

  function nodoIcono(nombre, clase) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `icono${clase ? ' ' + clase : ''}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', `${SPRITE}#${nombre}`);
    svg.appendChild(use);
    return svg;
  }

  // ------------------------------------------------------------ avisos flotantes

  const ICONO_TOAST = { success: 'check-circulo', error: 'alerta', warning: 'alerta', info: 'info' };
  const MAX_AVISOS = 4;

  function contenedorAvisos() {
    let c = document.getElementById('avisos');
    if (!c) {
      c = document.createElement('div');
      c.id = 'avisos';
      c.className = 'avisos';
      c.setAttribute('aria-live', 'polite');
      document.body.appendChild(c);
    }
    return c;
  }

  function cerrarToast(t) {
    if (!t || t.dataset.cerrando) return;
    t.dataset.cerrando = '1';
    clearTimeout(t._temporizador);
    t.classList.add('saliendo');
    setTimeout(() => t.remove(), reducido() ? 0 : 200);
  }

  /**
   * Muestra un aviso flotante. Entra y sale por el mismo borde.
   * @param {string} mensaje  Texto plano (se escribe con textContent).
   * @param {'success'|'error'|'warning'|'info'} tipo
   * @param {{duracion?: number, clave?: string}} opciones  `clave` evita duplicar el mismo aviso.
   */
  function toast(mensaje, tipo, opciones) {
    if (!mensaje) return null;
    const op = opciones || {};
    const clase = ICONO_TOAST[tipo] ? tipo : 'success';
    const c = contenedorAvisos();

    if (op.clave) {
      const previo = c.querySelector(`[data-clave="${CSS.escape(op.clave)}"]`);
      if (previo) cerrarToast(previo);
    }
    while (c.children.length >= MAX_AVISOS) c.firstElementChild.remove();

    const t = document.createElement('div');
    t.className = `toast ${clase} entrando`;
    t.setAttribute('role', clase === 'error' ? 'alert' : 'status');
    if (op.clave) t.dataset.clave = op.clave;

    const texto = document.createElement('span');
    texto.textContent = mensaje;

    const cerrar = document.createElement('button');
    cerrar.type = 'button';
    cerrar.className = 'toast-cerrar';
    cerrar.setAttribute('aria-label', 'Cerrar aviso');
    cerrar.appendChild(nodoIcono('cerrar'));
    cerrar.addEventListener('click', () => cerrarToast(t));

    t.append(nodoIcono(ICONO_TOAST[clase]), texto, cerrar);
    c.appendChild(t);

    // Doble fotograma: asegura que el navegador pinte el estado inicial antes de animar.
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.remove('entrando')));

    const duracion = op.duracion ?? (clase === 'error' ? 8000 : 5500);
    if (duracion > 0) t._temporizador = setTimeout(() => cerrarToast(t), duracion);
    return t;
  }

  // ------------------------------------------------------------ diálogo de confirmación

  /**
   * Diálogo propio. Devuelve una promesa con true (confirmó) o false (canceló / Escape).
   * @param {{titulo: string, texto?: string, nota?: string, confirmar?: string, cancelar?: string, peligro?: boolean}} op
   */
  function confirmar(op) {
    return new Promise(resolver => {
      if (typeof HTMLDialogElement === 'undefined') {
        resolver(global.confirm(`${op.titulo}\n\n${op.texto || ''}`));
        return;
      }

      const d = document.createElement('dialog');
      d.className = 'dialogo';
      d.setAttribute('aria-labelledby', 'dialogo-titulo');

      const cuerpo = document.createElement('div');
      cuerpo.className = 'dialogo-cuerpo';

      const marca = document.createElement('div');
      marca.className = `dialogo-icono${op.peligro ? '' : ' neutro'}`;
      marca.appendChild(nodoIcono(op.peligro ? 'papelera' : 'info', 'l'));

      const copia = document.createElement('div');
      const titulo = document.createElement('h2');
      titulo.id = 'dialogo-titulo';
      titulo.textContent = op.titulo;
      copia.appendChild(titulo);

      if (op.texto) {
        const p = document.createElement('p');
        p.className = 'dialogo-texto';
        p.textContent = op.texto;
        copia.appendChild(p);
      }

      if (op.nota) {
        const nota = document.createElement('div');
        nota.className = 'dialogo-nota';
        const span = document.createElement('span');
        span.textContent = op.nota;
        nota.append(nodoIcono('bitacora'), span);
        copia.appendChild(nota);
      }

      cuerpo.append(marca, copia);

      const acciones = document.createElement('div');
      acciones.className = 'dialogo-acciones';

      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'ghost';
      no.textContent = op.cancelar || 'Cancelar';

      const si = document.createElement('button');
      si.type = 'button';
      si.className = op.peligro ? 'danger lleno' : 'primary';
      si.textContent = op.confirmar || 'Confirmar';

      acciones.append(no, si);
      d.append(cuerpo, acciones);
      document.body.appendChild(d);

      let respuesta = false;
      const terminar = valor => { respuesta = valor; d.close(); };

      no.addEventListener('click', () => terminar(false));
      si.addEventListener('click', () => terminar(true));
      d.addEventListener('click', e => { if (e.target === d) terminar(false); }); // clic en el fondo
      d.addEventListener('close', () => {
        resolver(respuesta);
        setTimeout(() => d.remove(), reducido() ? 0 : 300);
      });

      d.showModal();
      no.focus(); // en acciones destructivas, el foco inicial va a "Cancelar"
    });
  }

  // ------------------------------------------------------------ esqueletos y cifras

  /** Rellena un contenedor con `n` bloques de carga. */
  function esqueletos(contenedor, n, clase) {
    if (!contenedor) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const b = document.createElement('div');
      b.className = `esqueleto ${clase || ''}`;
      b.setAttribute('aria-hidden', 'true');
      frag.appendChild(b);
    }
    contenedor.replaceChildren(frag);
  }

  /** Cuenta de 0 al valor. Solo para la primera carga de una página. */
  function contar(el, valor, duracion) {
    if (!el) return;
    const fin = Number(valor) || 0;
    if (reducido() || fin === 0) { el.textContent = String(fin); return; }
    const total = duracion || 500;
    const inicio = performance.now();
    const paso = ahora => {
      const t = Math.min(1, (ahora - inicio) / total);
      const suave = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(fin * suave));
      if (t < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }

  /** Marca hijos para entrada escalonada (máximo `tope`); el resto aparece sin retraso. */
  function escalonar(elementos, tope) {
    const max = tope || 8;
    Array.from(elementos).forEach((el, i) => {
      el.classList.add('entra');
      el.style.setProperty('--i', String(Math.min(i, max)));
      el.addEventListener('animationend', () => el.classList.remove('entra'), { once: true });
    });
  }

  // ------------------------------------------------------------ movimiento

  /** Ejecuta un cambio de DOM dentro de una View Transition si el navegador la soporta. */
  function transicion(cambio) {
    if (reducido() || typeof document.startViewTransition !== 'function') {
      cambio();
      return Promise.resolve();
    }
    const raiz = document.documentElement;
    try {
      raiz.classList.add('vt-local');
      return document.startViewTransition(cambio).finished
        .catch(() => {})
        .finally(() => raiz.classList.remove('vt-local'));
    } catch {
      raiz.classList.remove('vt-local');
      cambio();
      return Promise.resolve();
    }
  }

  /** Reinicia una animación CSS de una sola vez (p. ej. la sacudida del formulario). */
  function animarClase(el, clase) {
    if (!el) return;
    el.classList.remove(clase);
    void el.offsetWidth; // fuerza recálculo para poder repetir la animación
    el.classList.add(clase);
    el.addEventListener('animationend', () => el.classList.remove(clase), { once: true });
  }

  // ------------------------------------------------------------ burbuja de ayuda

  let burbujaEl = null;

  function mostrarBurbuja(ancla, texto, clase) {
    if (!ancla || !texto) return;
    if (!burbujaEl) {
      burbujaEl = document.createElement('div');
      burbujaEl.setAttribute('role', 'tooltip');
      document.body.appendChild(burbujaEl);
    }
    burbujaEl.className = `burbuja ${clase || ''}`;
    burbujaEl.textContent = texto;

    const r = ancla.getBoundingClientRect();
    const b = burbujaEl.getBoundingClientRect();
    const margen = 8;
    let x = r.left + r.width / 2 - b.width / 2;
    x = Math.max(margen, Math.min(x, global.innerWidth - b.width - margen));
    let y = r.top - b.height - 6;
    if (y < margen) y = r.bottom + 6;
    burbujaEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    burbujaEl.classList.add('visible');
  }

  function ocultarBurbuja() {
    if (burbujaEl) burbujaEl.classList.remove('visible');
  }

  // ------------------------------------------------------------ varios

  async function copiar(texto, mensaje) {
    try {
      await navigator.clipboard.writeText(String(texto));
      toast(mensaje || 'Copiado al portapapeles.', 'success', { duracion: 2200, clave: 'copiar' });
      return true;
    } catch {
      toast('No se pudo copiar. Selecciona el texto y cópialo manualmente.', 'warning', { clave: 'copiar' });
      return false;
    }
  }

  function haceCuanto(iso, ahora) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
    const seg = Math.round(((ahora ?? Date.now()) - d.getTime()) / 1000);
    if (seg < 60) return 'hace un momento';
    const min = Math.round(seg / 60);
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const dias = Math.round(h / 24);
    if (dias < 30) return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
    return d.toLocaleDateString('es-PA', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fechaCompleta(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
    return d.toLocaleString('es-PA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /** HTML del sello de integridad. `dibuja` anima el trazo del check una sola vez. */
  function sello(estado, dibuja) {
    const alerta = estado === 'alerta';
    const marca = alerta
      ? '<path class="sello-check" d="M24 16v10M24 31.5h.01"/>'
      : '<path class="sello-check" d="m16.5 24.5 5.2 5.200L32 18.5"/>';
    return `<svg class="sello${alerta ? ' alerta' : ''}${dibuja && !alerta ? ' dibuja' : ''}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path class="sello-escudo" d="M24 5.5 39 11v12c0 9-6 15.5-15 18.5C15 38.5 9 32 9 23V11z"/>${marca}</svg>`;
  }

  // Sombra de la cabecera al desplazar la página.
  function vigilarCabecera() {
    const cabecera = document.querySelector('.app-header');
    if (!cabecera) return;
    const actualizar = () => cabecera.classList.toggle('con-scroll', global.scrollY > 4);
    actualizar();
    global.addEventListener('scroll', actualizar, { passive: true });
  }

  // Luz que sigue al cursor sobre las tarjetas pequeñas (solo con ratón).
  // Las tablas y listas largas quedan fuera: ahí se leen datos y no debe moverse nada.
  function vigilarLuz() {
    if (!global.matchMedia || !global.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let pendiente = false, x = 0, y = 0, tarjeta = null;
    document.addEventListener('pointermove', e => {
      const t = e.target instanceof Element ? e.target.closest('.tarjeta:not(.panel):not(.tabla-tarjeta)') : null;
      if (tarjeta && tarjeta !== t) tarjeta.classList.remove('con-luz');
      tarjeta = t;
      if (!t) return;
      x = e.clientX; y = e.clientY;
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => {
        pendiente = false;
        if (!tarjeta) return;
        const r = tarjeta.getBoundingClientRect();
        tarjeta.classList.add('con-luz');
        tarjeta.style.setProperty('--mx', (x - r.left) + 'px');
        tarjeta.style.setProperty('--my', (y - r.top) + 'px');
      });
    }, { passive: true });
  }

  // La transición entre páginas es decorativa: si el navegador la cancela
  // (redirecciones, pestaña en segundo plano) no debe quedar un error en consola.
  const callarTransicion = e => {
    if (!e.viewTransition) return;
    e.viewTransition.ready.catch(() => {});
    e.viewTransition.finished.catch(() => {});
    e.viewTransition.updateCallbackDone?.catch(() => {});
  };
  global.addEventListener('pagereveal', callarTransicion);
  global.addEventListener('pageswap', callarTransicion);

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', vigilarCabecera);
    else vigilarCabecera();
    vigilarLuz();
  }

  global.ValiaUI = {
    reducido, escapar, icono, nodoIcono, toast, cerrarToast, confirmar, esqueletos, contar, escalonar,
    transicion, animarClase, mostrarBurbuja, ocultarBurbuja, copiar, haceCuanto, fechaCompleta, sello
  };
})(window);
