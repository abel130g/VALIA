/**
 * VALIA · Gestión de usuarios de la organización (Sprint 8 · HU-10)
 *
 * Rutas REALES del backend (src/routes/usuarios.ts; docs/sprint8/CONTRATO-API-FRONTEND-S8.md),
 * siempre sobre la organización ACTIVA de la sesión: el frontend nunca envía un id de organización.
 *   GET  /api/usuarios                       → { total, usuarios: [{ usuarioId, nombres, apellidos, email,
 *                                               cargo, estado, roles, ultimoAcceso }], rolesAsignables: [codigo] }
 *   POST /api/usuarios                       → 201 { usuarioId }   (body: nombres, apellidos, email, cargo?, roles, password)
 *   PUT  /api/usuarios/:usuarioId/roles      → { exitoso }
 *   POST /api/usuarios/:usuarioId/desactivar | /activar → { exitoso }   (sin usuario: se recarga la lista)
 * No hay `esUstedMismo` (se compara el correo con el de la sesión) ni catálogo de roles
 * (nombres y descripciones locales; la lista asignable la da `rolesAsignables`).
 *
 * La interfaz impide lo evidente (desactivarse a uno mismo, quitarse el rol de administrador,
 * dejar a la organización sin administrador activo, ofrecer roles no asignables), pero el que
 * manda es el servidor: cualquier error suyo se muestra con su `mensaje`.
 *
 * Seguridad: todo texto que llega del servidor se escribe con textContent.
 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const UI = window.ValiaUI;
  const Auth = window.ValiaAuth;

  const RUTA_USUARIOS = '/api/usuarios';

  const MIN_CLAVE = 10;
  const MAX_CLAVE = 72; // el backend acepta de 10 a 72 caracteres (bcrypt solo usa los primeros 72 bytes)
  const ROL_ADMIN = 'ADMIN_EMPRESA';
  const ROL_POR_DEFECTO = 'ELABORADOR_EMPRESA';

  // El backend no publica un catálogo de roles: nombre y descripción son locales.
  // Qué roles se pueden asignar lo dice el servidor (`rolesAsignables`); si no llega, ninguno.
  const DESCRIPCION_ROL = {
    ELABORADOR_EMPRESA: 'Carga, revisa y corrige planillas de la organización.',
    ADMIN_EMPRESA: 'Gestiona los usuarios de la organización y sus roles.'
  };

  const MENSAJES_ESTADO = {
    403: 'No tienes permiso para esta acción.',
    404: 'No encontramos a esa persona en tu organización. Actualiza la lista e inténtalo de nuevo.',
    409: 'La acción no se puede completar por el estado actual de la cuenta.',
    429: 'Se hicieron demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.',
    red: 'No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.',
    otro: 'No se pudo completar la acción. Inténtalo de nuevo en unos minutos.'
  };

  let sesion = null;
  let usuarios = [];
  let asignables = []; // códigos de rol que el servidor permite asignar al administrador
  let filtro = 'todos';
  let texto = '';
  let ocupado = false;

  // ------------------------------------------------------------ utilidades

  function normalizar(valor) {
    return String(valor ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function nombreCompleto(u) {
    return `${u.nombres || ''} ${u.apellidos || ''}`.trim() || u.email || 'Usuario';
  }

  function plural(n, uno, varios) {
    return `${n} ${n === 1 ? uno : varios}`;
  }

  function el(tag, clase, contenido) {
    const nodo = document.createElement(tag);
    if (clase) nodo.className = clase;
    if (contenido !== undefined && contenido !== null) nodo.textContent = contenido;
    return nodo;
  }

  function mostrar(estado) {
    for (const id of ['usr-cargando', 'usr-prohibido', 'usr-no-disponible', 'usr-error', 'usr-panel']) {
      $(id).hidden = id !== `usr-${estado}`;
    }
    $('usr-cargando').setAttribute('aria-busy', String(estado === 'cargando'));
  }

  /**
   * Petición a la API. Nunca lanza: devuelve { ok, status, data, mensaje }.
   * `mensaje` es el del servidor si parece seguro; si no, uno genérico según el estado.
   */
  async function pedir(url, metodo, cuerpo) {
    let res;
    try {
      res = await fetch(url, {
        method: metodo || 'GET',
        headers: cuerpo ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        sinAviso403: true // esta pantalla explica el 403 por sí misma
      });
    } catch (error) {
      if (error && error.message === 'Sesión expirada') return { ok: false, status: 401, data: null, mensaje: '' }; // ya se redirige
      return { ok: false, status: 0, data: null, mensaje: MENSAJES_ESTADO.red };
    }
    const data = await res.json().catch(() => null);
    const respaldo = MENSAJES_ESTADO[res.status] || (res.status >= 500 ? 'Ocurrió un problema inesperado. Tus datos no se modificaron; inténtalo de nuevo en unos minutos.' : MENSAJES_ESTADO.otro);
    return { ok: res.ok, status: res.status, data, mensaje: res.ok ? '' : (res.status >= 500 ? respaldo : window.ValiaApi.mensajeDe(data, respaldo)) };
  }

  function avisoError(mensaje) {
    if (mensaje) UI.toast(mensaje, 'error', { clave: 'usuarios-error' });
  }

  // ------------------------------------------------------------ carga

  /** Roles que se ofrecen al crear o editar: los que el servidor dice que este administrador puede asignar. */
  function rolesAsignables() {
    return asignables.map(codigo => ({ codigo, nombre: Auth.etiquetaRol(codigo), descripcion: DESCRIPCION_ROL[codigo] || '', asignable: true }));
  }

  function nombreRol(codigo) {
    return Auth.etiquetaRol(codigo);
  }

  /** Es la propia cuenta de la sesión (el backend no marca `esUstedMismo`: se compara el correo). */
  function esPropio(u) {
    return !!sesion && !!sesion.email && String(u.email || '').toLowerCase() === String(sesion.email).toLowerCase();
  }

  /**
   * El backend responde 403 ROL_SUPERIOR si el usuario tiene algún rol que este administrador no puede asignar
   * (p. ej. un rol de la CSS): no se le puede cambiar roles ni desactivar desde aquí.
   */
  function fueraDeAlcance(u) {
    return (u.roles || []).some(r => !asignables.includes(r));
  }

  function administradoresActivos() {
    return usuarios.filter(u => u.estado === 'ACTIVA' && (u.roles || []).includes(ROL_ADMIN));
  }

  async function cargar(inicial) {
    if (inicial) {
      mostrar('cargando');
      UI.esqueletos($('usr-esqueletos'), 5, 'usr-esq');
    }

    const lista = await pedir(RUTA_USUARIOS);
    if (lista.status === 401) return;

    // Una API que no existe (404, a veces con HTML) no es un error del usuario: es "aún no disponible".
    if (lista.status === 404 || lista.status === 405 || (lista.ok && !Array.isArray(lista.data && lista.data.usuarios))) {
      mostrar('no-disponible');
      return;
    }
    if (lista.status === 403) {
      $('usr-prohibido-texto').textContent = `${lista.mensaje} Esta pantalla es solo para administradores de la organización.`;
      mostrar('prohibido');
      return;
    }
    if (!lista.ok) {
      $('usr-error-texto').textContent = lista.mensaje;
      mostrar('error');
      return;
    }

    usuarios = lista.data.usuarios.filter(u => u && u.usuarioId);
    asignables = Array.isArray(lista.data.rolesAsignables) ? lista.data.rolesAsignables.filter(r => typeof r === 'string') : [];

    mostrar('panel');
    renderizar();
  }

  // ------------------------------------------------------------ lista

  function visibles() {
    const q = normalizar(texto);
    return usuarios.filter(u => {
      if (filtro !== 'todos' && u.estado !== filtro) return false;
      if (!q) return true;
      return [u.nombres, u.apellidos, u.email, u.cargo].some(v => normalizar(v).includes(q));
    });
  }

  function chipRoles(u) {
    const celda = el('div', 'usr-roles-chips');
    const lista = u.roles || [];
    if (!lista.length) celda.appendChild(el('span', 'chip plano', 'Sin rol'));
    for (const codigo of lista) celda.appendChild(el('span', `chip${codigo === ROL_ADMIN ? ' info' : ''}`, nombreRol(codigo)));
    return celda;
  }

  function celda(etiqueta, ...hijos) {
    const td = document.createElement('td');
    td.dataset.etiqueta = etiqueta;
    td.append(...hijos);
    return td;
  }

  function boton(clase, etiqueta, icono, accion, id) {
    const b = el('button', clase);
    b.type = 'button';
    b.dataset.accion = accion;
    b.dataset.id = id;
    if (icono) b.appendChild(UI.nodoIcono(icono, 's'));
    b.append(etiqueta);
    return b;
  }

  function fila(u, unicoAdmin) {
    const tr = document.createElement('tr');
    tr.dataset.id = u.usuarioId;
    if (u.estado !== 'ACTIVA') tr.classList.add('usr-inactivo');
    const propio = esPropio(u);
    const ajeno = fueraDeAlcance(u);

    const nombre = el('div', 'usr-nombre');
    const linea = el('strong', null, nombreCompleto(u));
    nombre.appendChild(linea);
    if (propio) nombre.appendChild(el('span', 'chip info', 'Tú'));
    const persona = el('div', 'usr-persona');
    persona.append(nombre, el('small', 'usr-correo', u.email || ''));
    if (u.cargo) persona.appendChild(el('small', 'usr-cargo', u.cargo));

    const activo = u.estado === 'ACTIVA';
    const estado = el('span', `chip estado ${activo ? 'success' : 'plano'}`, activo ? 'Activo' : 'Desactivado');

    const acceso = el('span', 'usr-acceso', u.ultimoAcceso ? UI.haceCuanto(u.ultimoAcceso) : 'Nunca');
    if (u.ultimoAcceso) acceso.title = UI.fechaCompleta(u.ultimoAcceso);

    const acciones = el('div', 'usr-acciones');
    const editar = boton('ghost s', 'Roles', 'editar', 'roles', u.usuarioId);
    editar.setAttribute('aria-label', `Editar roles de ${nombreCompleto(u)}`);
    if (ajeno) {
      editar.disabled = true;
      editar.title = 'Tiene un rol que no puedes gestionar desde esta pantalla.';
    }
    acciones.appendChild(editar);

    if (activo) {
      const desactivar = boton('danger s', 'Desactivar', null, 'desactivar', u.usuarioId);
      desactivar.setAttribute('aria-label', `Desactivar a ${nombreCompleto(u)}`);
      if (propio) {
        desactivar.disabled = true;
        desactivar.title = 'No puedes desactivar tu propia cuenta.';
      } else if (unicoAdmin === u.usuarioId) {
        desactivar.disabled = true;
        desactivar.title = 'Es el único administrador activo: la organización debe conservar al menos uno.';
      } else if (ajeno) {
        desactivar.disabled = true;
        desactivar.title = 'Tiene un rol que no puedes gestionar desde esta pantalla.';
      }
      acciones.appendChild(desactivar);
    } else {
      const reactivar = boton('ghost s', 'Reactivar', null, 'activar', u.usuarioId);
      reactivar.setAttribute('aria-label', `Reactivar a ${nombreCompleto(u)}`);
      if (ajeno) {
        reactivar.disabled = true;
        reactivar.title = 'Tiene un rol que no puedes gestionar desde esta pantalla.';
      }
      acciones.appendChild(reactivar);
    }

    tr.append(
      celda('Persona', persona),
      celda('Roles', chipRoles(u)),
      celda('Estado', estado),
      celda('Último acceso', acceso),
      celda('Acciones', acciones)
    );
    return tr;
  }

  function renderizar() {
    const activos = usuarios.filter(u => u.estado === 'ACTIVA').length;
    $('usr-cuenta-todos').textContent = String(usuarios.length);
    $('usr-cuenta-activos').textContent = String(activos);
    $('usr-cuenta-inactivos').textContent = String(usuarios.length - activos);

    const lista = visibles();
    const hayFiltro = filtro !== 'todos' || texto;
    $('usr-sub').textContent = hayFiltro
      ? `${lista.length} de ${plural(usuarios.length, 'persona', 'personas')}`
      : `${plural(usuarios.length, 'persona', 'personas')} · ${plural(activos, 'activa', 'activas')}`;

    const admins = administradoresActivos();
    const unicoAdmin = admins.length === 1 ? admins[0].usuarioId : null;

    $('usr-sin-resultados').hidden = lista.length > 0;
    $('usr-tabla').hidden = lista.length === 0;
    $('usr-cuerpo').replaceChildren(...lista.map(u => fila(u, unicoAdmin)));
  }

  function enfocar(id, accion) {
    const objetivo = document.querySelector(`#usr-cuerpo [data-id="${CSS.escape(id)}"][data-accion="${accion}"]`)
      || document.querySelector(`#usr-cuerpo [data-id="${CSS.escape(id)}"]:not(:disabled)`);
    if (objetivo) objetivo.focus();
  }

  // ------------------------------------------------------------ acciones sobre una cuenta

  async function cambiarEstado(u, activar) {
    const nombre = nombreCompleto(u);
    const confirmado = await UI.confirmar(activar
      ? {
        titulo: `¿Reactivar a ${nombre}?`,
        texto: 'Podrá volver a iniciar sesión en VALIA con el acceso que tenía en esta organización.',
        confirmar: 'Reactivar'
      }
      : {
        titulo: `¿Desactivar a ${nombre}?`,
        texto: 'Perderá el acceso a esta organización y todas sus sesiones abiertas se cerrarán de inmediato. Podrás reactivar su cuenta cuando quieras.',
        confirmar: 'Desactivar',
        peligro: true
      });
    if (!confirmado || ocupado) return;

    ocupado = true;
    document.querySelectorAll('#usr-cuerpo button').forEach(b => { b.disabled = true; });
    const r = await pedir(`${RUTA_USUARIOS}/${encodeURIComponent(u.usuarioId)}/${activar ? 'activar' : 'desactivar'}`, 'POST');
    ocupado = false;

    if (r.status === 401) return;
    if (!r.ok) {
      avisoError(r.mensaje); // ULTIMO_ADMINISTRADOR, ROL_SUPERIOR, USUARIO_BLOQUEADO, USUARIO_NO_ENCONTRADO…: manda el servidor
      if (r.status === 404) { await cargar(false); return; } // la persona ya no está en la lista
      renderizar(); // vuelve a habilitar los botones con las reglas de la interfaz
      enfocar(u.usuarioId, activar ? 'activar' : 'desactivar');
      return;
    }
    UI.toast(activar ? `${nombre} puede volver a iniciar sesión.` : `${nombre} fue desactivado y sus sesiones se cerraron.`, 'success');
    await cargar(false); // el backend responde solo { exitoso }: se recarga la lista
    enfocar(u.usuarioId, activar ? 'desactivar' : 'activar');
  }

  // ------------------------------------------------------------ formularios (utilidades)

  function campoError(idCampo, mensaje) {
    const entrada = $(idCampo);
    const error = $(`${idCampo}-error`);
    if (!error) return;
    error.hidden = !mensaje;
    error.textContent = mensaje || '';
    if (entrada) {
      if (mensaje) entrada.setAttribute('aria-invalid', 'true');
      else entrada.removeAttribute('aria-invalid');
    }
  }

  function limpiarErrores(formulario) {
    formulario.querySelectorAll('.usr-error').forEach(e => { e.hidden = true; e.textContent = ''; });
    formulario.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
  }

  function banner(id, mensaje) {
    const caja = $(id);
    caja.hidden = !mensaje;
    caja.textContent = mensaje || '';
  }

  function ocupadoFormulario(boton, textoBoton, activo) {
    boton.disabled = activo;
    boton.setAttribute('aria-busy', String(activo));
    boton.textContent = activo ? 'Guardando…' : textoBoton;
  }

  function pintarRoles(contenedor, seleccion, opciones) {
    const op = opciones || {};
    const ya = new Set(seleccion);
    const catalogo = rolesAsignables().slice();
    // Roles que la persona ya tiene pero no se pueden asignar desde aquí: se muestran bloqueados.
    for (const codigo of seleccion) {
      if (!catalogo.some(r => r.codigo === codigo)) catalogo.push({ codigo, nombre: nombreRol(codigo), descripcion: 'Rol que no se puede modificar desde esta pantalla.', asignable: false });
    }

    contenedor.replaceChildren(...catalogo.map(r => {
      const etiqueta = el('label', 'usr-rol');
      const caja = document.createElement('input');
      caja.type = 'checkbox';
      caja.name = 'roles';
      caja.value = r.codigo;
      caja.checked = ya.has(r.codigo);
      const fijo = r.asignable === false || (op.fijos && op.fijos.includes(r.codigo));
      if (fijo) caja.disabled = true;
      const cuerpo = el('span', 'usr-rol-texto');
      cuerpo.append(el('strong', null, r.nombre || Auth.etiquetaRol(r.codigo)));
      if (r.descripcion) cuerpo.appendChild(el('small', null, r.descripcion));
      if (op.fijos && op.fijos.includes(r.codigo) && op.motivoFijo) cuerpo.appendChild(el('small', 'usr-rol-motivo', op.motivoFijo));
      etiqueta.append(caja, cuerpo);
      return etiqueta;
    }));
  }

  function rolesMarcados(contenedor) {
    return Array.from(contenedor.querySelectorAll('input[name="roles"]'))
      .filter(c => c.checked)
      .map(c => c.value);
  }

  // ------------------------------------------------------------ crear usuario

  const CAMPOS_CREAR = { nombres: 'crear-nombres', apellidos: 'crear-apellidos', email: 'crear-email', cargo: 'crear-cargo', password: 'crear-clave', roles: 'crear-roles' };

  /** bcrypt solo usa los primeros 72 BYTES: un texto con acentos o emojis puede pasar de 72 bytes con menos caracteres. */
  function bytes(valor) {
    return new TextEncoder().encode(valor).length;
  }

  function requisitosClave(valor) {
    return { largo: valor.length >= MIN_CLAVE && valor.length <= MAX_CLAVE && bytes(valor) <= MAX_CLAVE };
  }

  function pintarRequisitos() {
    const estado = requisitosClave($('crear-clave').value);
    document.querySelectorAll('#crear-clave-requisitos li').forEach(li => {
      li.classList.toggle('cumple', !!estado[li.dataset.requisito]);
    });
  }

  function abrirCrear() {
    const formulario = $('form-crear');
    formulario.reset();
    limpiarErrores(formulario);
    banner('crear-error', '');
    $('crear-clave').type = 'password';
    $('crear-clave-ver').textContent = 'Mostrar';
    $('crear-clave-ver').setAttribute('aria-pressed', 'false');
    ocupadoFormulario($('crear-enviar'), 'Crear usuario', false);
    pintarRoles($('crear-roles'), rolesAsignables().some(r => r.codigo === ROL_POR_DEFECTO) ? [ROL_POR_DEFECTO] : []);
    pintarRequisitos();
    $('dlg-crear').showModal();
    $('crear-nombres').focus();
  }

  function validarCrear() {
    const errores = {};
    const v = id => $(id).value.trim();
    if (!v('crear-nombres')) errores.nombres = 'Ingresa los nombres.';
    if (!v('crear-apellidos')) errores.apellidos = 'Ingresa los apellidos.';
    if (!v('crear-email')) errores.email = 'Ingresa el correo electrónico.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('crear-email'))) errores.email = 'Ingresa un correo electrónico válido.';
    const valorClave = $('crear-clave').value;
    if (valorClave.length < MIN_CLAVE) errores.password = `La contraseña debe tener entre ${MIN_CLAVE} y ${MAX_CLAVE} caracteres.`;
    else if (!requisitosClave(valorClave).largo) errores.password = `La contraseña es demasiado larga: máximo ${MAX_CLAVE} caracteres (los acentos y símbolos ocupan más).`;
    if (!rolesMarcados($('crear-roles')).length) errores.roles = 'Elige al menos un rol.';
    return errores;
  }

  function mostrarErroresCampos(errores) {
    let primero = null;
    for (const [campo, mensaje] of Object.entries(errores)) {
      const id = CAMPOS_CREAR[campo];
      if (!id) continue;
      campoError(id, mensaje);
      if (!primero) primero = id;
    }
    if (primero) {
      const destino = primero === 'crear-roles' ? $(primero).querySelector('input:not(:disabled)') : $(primero);
      if (destino) destino.focus();
    }
  }

  async function enviarCrear(evento) {
    evento.preventDefault();
    if ($('crear-enviar').disabled) return;
    limpiarErrores($('form-crear'));
    banner('crear-error', '');

    const errores = validarCrear();
    if (Object.keys(errores).length) {
      mostrarErroresCampos(errores);
      return;
    }

    const cuerpo = {
      nombres: $('crear-nombres').value.trim(),
      apellidos: $('crear-apellidos').value.trim(),
      email: $('crear-email').value.trim(),
      roles: rolesMarcados($('crear-roles')),
      password: $('crear-clave').value
    };
    // El backend rechaza un cargo vacío (400): si no se escribió, el campo no se envía.
    const cargo = $('crear-cargo').value.trim();
    if (cargo) cuerpo.cargo = cargo;

    ocupadoFormulario($('crear-enviar'), 'Crear usuario', true);
    const r = await pedir(RUTA_USUARIOS, 'POST', cuerpo);
    if (r.status === 401) return;
    ocupadoFormulario($('crear-enviar'), 'Crear usuario', false);

    if (r.ok) {
      $('dlg-crear').close();
      UI.toast(`${cuerpo.nombres} ${cuerpo.apellidos} ya puede iniciar sesión con la contraseña inicial.`, 'success');
      await cargar(false);
      return;
    }

    // Errores reales: 409 EMAIL_EXISTENTE (bajo el correo); 403 ROL_NO_ASIGNABLE, 400 ROL_INVALIDO y el 400 sin código
    // de validación se muestran con el mensaje del servidor en el aviso del diálogo.
    const codigo = r.data && r.data.codigo;
    if (codigo === 'EMAIL_EXISTENTE') {
      campoError('crear-email', r.mensaje);
      $('crear-email').focus();
    } else {
      banner('crear-error', r.mensaje);
    }
  }

  // ------------------------------------------------------------ editar roles

  let editando = null;

  function abrirRoles(u) {
    editando = u;
    $('form-roles').reset();
    limpiarErrores($('form-roles'));
    banner('roles-error', '');
    $('roles-persona').textContent = nombreCompleto(u);

    const actuales = u.roles || [];
    const unico = u.estado === 'ACTIVA' && actuales.includes(ROL_ADMIN) && administradoresActivos().length === 1;
    const propioAdmin = esPropio(u) && actuales.includes(ROL_ADMIN);
    const fijos = [];
    let motivo = '';
    if (propioAdmin) { fijos.push(ROL_ADMIN); motivo = 'No puedes quitarte este rol a ti mismo.'; }
    else if (unico) { fijos.push(ROL_ADMIN); motivo = 'Es el único administrador activo: la organización debe conservar al menos uno.'; }

    $('roles-aviso-propio').hidden = !propioAdmin;
    pintarRoles($('roles-lista'), actuales, { fijos, motivoFijo: motivo });
    ocupadoFormulario($('roles-enviar'), 'Guardar roles', false);
    $('dlg-roles').showModal();
    const primero = $('roles-lista').querySelector('input:not(:disabled)');
    if (primero) primero.focus();
  }

  async function enviarRoles(evento) {
    evento.preventDefault();
    if ($('roles-enviar').disabled || !editando) return;
    limpiarErrores($('form-roles'));
    banner('roles-error', '');

    const marcados = rolesMarcados($('roles-lista'));
    // Los roles bloqueados (no asignables o fijos) forman parte del resultado: la lista se reemplaza completa.
    const bloqueados = Array.from($('roles-lista').querySelectorAll('input:disabled:checked')).map(c => c.value);
    const nuevos = Array.from(new Set([...marcados, ...bloqueados]));
    if (!nuevos.length) {
      campoError('roles-roles', 'Elige al menos un rol.');
      return;
    }

    const antes = (editando.roles || []).slice().sort().join('|');
    if (antes === nuevos.slice().sort().join('|')) {
      $('dlg-roles').close();
      UI.toast('No hay cambios en los roles.', 'info', { duracion: 2500 });
      return;
    }

    const persona = editando;
    ocupadoFormulario($('roles-enviar'), 'Guardar roles', true);
    const r = await pedir(`${RUTA_USUARIOS}/${encodeURIComponent(persona.usuarioId)}/roles`, 'PUT', { roles: nuevos });
    if (r.status === 401) return;
    ocupadoFormulario($('roles-enviar'), 'Guardar roles', false);

    if (!r.ok) {
      banner('roles-error', r.mensaje); // 409 ULTIMO_ADMINISTRADOR, 403 ROL_SUPERIOR / ROL_NO_ASIGNABLE, 404, 400 ROL_INVALIDO: manda el servidor
      return;
    }
    $('dlg-roles').close();
    UI.toast(`Roles de ${nombreCompleto(persona)} actualizados.`, 'success');
    await cargar(false);
    enfocar(persona.usuarioId, 'roles');
  }

  // ------------------------------------------------------------ eventos

  function enlazar() {
    $('usr-nuevo').addEventListener('click', abrirCrear);
    $('usr-reintentar').addEventListener('click', () => cargar(true));

    $('usr-buscar').addEventListener('input', e => { texto = e.target.value.trim(); renderizar(); });

    document.querySelectorAll('[data-filtro]').forEach(b => b.addEventListener('click', () => {
      filtro = b.dataset.filtro;
      document.querySelectorAll('[data-filtro]').forEach(x => {
        const activo = x === b;
        x.classList.toggle('active', activo);
        x.setAttribute('aria-pressed', String(activo));
      });
      renderizar();
    }));

    $('usr-cuerpo').addEventListener('click', e => {
      const b = e.target instanceof Element ? e.target.closest('button[data-accion]') : null;
      if (!b || b.disabled) return;
      const u = usuarios.find(x => x.usuarioId === b.dataset.id);
      if (!u) return;
      if (b.dataset.accion === 'roles') abrirRoles(u);
      else cambiarEstado(u, b.dataset.accion === 'activar');
    });

    $('form-crear').addEventListener('submit', enviarCrear);
    $('form-roles').addEventListener('submit', enviarRoles);
    $('crear-clave').addEventListener('input', pintarRequisitos);
    // Un error de campo desaparece en cuanto la persona vuelve a editarlo.
    $('form-crear').addEventListener('input', e => {
      const id = e.target.id;
      if (id && $(`${id}-error`)) campoError(id, '');
      if (e.target.name === 'roles') campoError('crear-roles', '');
    });
    $('form-roles').addEventListener('input', e => { if (e.target.name === 'roles') campoError('roles-roles', ''); });
    $('crear-clave-ver').addEventListener('click', () => {
      const mostrarClave = $('crear-clave').type === 'password';
      $('crear-clave').type = mostrarClave ? 'text' : 'password';
      $('crear-clave-ver').textContent = mostrarClave ? 'Ocultar' : 'Mostrar';
      $('crear-clave-ver').setAttribute('aria-pressed', String(mostrarClave));
    });

    document.querySelectorAll('dialog [data-cerrar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    document.querySelectorAll('dialog.dialogo-formulario').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
  }

  async function iniciar() {
    enlazar();
    sesion = await Auth.listo;
    if (!sesion) {
      $('usr-error-texto').textContent = 'No pudimos confirmar tu sesión. Recarga la página o vuelve a iniciar sesión.';
      mostrar('error');
      return;
    }
    $('usr-organizacion').textContent = sesion.organizacion || 'tu organización';

    // Solo presentación: sin el rol no se pide nada. Quien manda es el servidor (403).
    if (!Auth.esAdmin(sesion) || Auth.esAuditor(sesion)) {
      mostrar('prohibido');
      return;
    }
    cargar(true);
  }

  iniciar();
})();
