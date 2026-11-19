// ============================================================
// VALIA · Sesión, menú de usuario y modo auditor
// ============================================================
const fetchOriginal = window.fetch.bind(window);

const ROLES_VALIA = {
  ELABORADOR_EMPRESA: 'Elaborador de planillas',
  ADMIN_EMPRESA: 'Administrador de empresa',
  OPERADOR_CSS: 'Operador CSS',
  AUDITOR_CSS: 'Auditor CSS',
  ADMIN_SEGURIDAD_CSS: 'Administrador de seguridad CSS'
};

const CLAVE_AUDITOR = 'valia:auditor';

function sesionExpirada() {
  const destino = encodeURIComponent(location.pathname + location.search);
  location.replace(`/login.html?motivo=sesion-expirada&volver=${destino}`);
}

const MENSAJE_SIN_PERMISO = 'No tienes permisos para realizar esta acción con tu rol actual.';

function avisoSinPermiso(mensaje) {
  window.ValiaUI?.toast(mensaje || MENSAJE_SIN_PERMISO, 'warning', { clave: 'sin-permiso' });
}

// Un 403 muestra el `mensaje` del servidor si lo trae (p. ej. «No tienes permiso para esta acción.»).
// Quien ya explica el error en su propia pantalla pasa `sinAviso403: true` en las opciones de fetch.
async function avisarSinPermiso(res) {
  const datos = await res.clone().json().catch(() => null);
  const texto = window.ValiaApi ? window.ValiaApi.mensajeDe(datos, MENSAJE_SIN_PERMISO) : MENSAJE_SIN_PERMISO;
  avisoSinPermiso(texto);
}

window.fetch = async (...args) => {
  const res = await fetchOriginal(...args);

  if (res.status === 401) {
    sesionExpirada();
    throw new Error('Sesión expirada');
  }

  if (res.status === 403 && !(args[1] && args[1].sinAviso403)) await avisarSinPermiso(res);

  return res;
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function iniciales(nombre) {
  const partes = String(nombre || 'Usuario')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return partes.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'U';
}

function esAuditor(usuario) {
  const u = usuario || window.valiaUsuario;
  return !!u && Array.isArray(u.roles) && u.roles.includes('AUDITOR_CSS');
}

/** Administrador de la organización activa (gestiona usuarios). Solo presentación: el backend decide. */
function esAdmin(usuario) {
  const u = usuario || window.valiaUsuario;
  return !!u && Array.isArray(u.roles) && u.roles.includes('ADMIN_EMPRESA');
}

/**
 * Unifica la respuesta de /api/auth/me. El backend real entrega, fuera de `usuario`:
 *   organizacionActiva: { id, nombre } y organizacionesDisponibles: [{ id, nombre }]
 * (sin roles por organización: `usuario.roles` son los de la organización activa).
 * El resto del frontend lee `organizacionId` y `organizaciones` del usuario.
 */
function normalizarSesion(data) {
  const usuario = { ...data.usuario };
  const activa = data.organizacionActiva;
  if (activa && activa.id) {
    usuario.organizacionId = activa.id;
    if (activa.nombre) usuario.organizacion = activa.nombre;
  }
  if (Array.isArray(data.organizacionesDisponibles)) {
    usuario.organizaciones = data.organizacionesDisponibles.filter(o => o && o.id).map(o => ({ id: o.id, nombre: o.nombre }));
  }
  return usuario;
}

/** Organizaciones a las que pertenece la persona. Sin el dato se asume una sola (sin selector). */
function organizacionesDe(usuario) {
  const u = usuario || window.valiaUsuario;
  if (!u) return [];
  if (Array.isArray(u.organizaciones) && u.organizaciones.length) return u.organizaciones.filter(o => o && o.id);
  return [];
}

function etiquetaRol(rol) {
  return ROLES_VALIA[rol] || rol;
}

// ------------------------------------------------------------ modo auditor (PB-11)
// Solo presentación: quien autoriza cada acción es siempre el backend.

function aplicarModoAuditor(activo) {
  document.body.classList.toggle('modo-auditor', activo);

  const historial = document.querySelector('[data-nav="historial"] span');
  if (historial) historial.textContent = activo ? 'Planillas' : 'Mis planillas';

  let franja = document.getElementById('franja-auditor');
  if (activo && !franja) {
    const cabecera = document.querySelector('.app-header');
    if (!cabecera) return;
    franja = document.createElement('div');
    franja.id = 'franja-auditor';
    franja.className = 'franja-auditor';
    franja.setAttribute('role', 'note');
    franja.innerHTML = `${window.ValiaUI ? window.ValiaUI.icono('ojo', 's') : ''}<span><strong>Modo auditor</strong> · solo lectura. No puedes cargar, corregir ni eliminar planillas.</span>`;
    cabecera.insertAdjacentElement('afterend', franja);
  } else if (!activo && franja) {
    franja.remove();
  }
}

// Se aplica de inmediato con el valor de la sesión del navegador para evitar un parpadeo.
try {
  if (sessionStorage.getItem(CLAVE_AUDITOR) === '1') aplicarModoAuditor(true);
} catch { /* almacenamiento no disponible: se aplica al recibir /api/auth/me */ }

function encaminarPorRol(usuario) {
  const auditor = esAuditor(usuario);
  try { sessionStorage.setItem(CLAVE_AUDITOR, auditor ? '1' : '0'); } catch { /* sin almacenamiento */ }
  aplicarModoAuditor(auditor);
  document.body.classList.toggle('rol-admin', esAdmin(usuario) && !auditor);

  const pagina = document.body.dataset.pagina;
  if (auditor && pagina === 'carga') location.replace('/dashboard.html');
  if (!auditor && pagina === 'bitacora') location.replace('/dashboard.html');
}

// ------------------------------------------------------------ organización activa (HU-10)
// Solo aparece si la sesión trae más de una organización. La organización activa vive en la
// sesión del servidor: el frontend nunca la envía como filtro en las consultas, solo pide cambiarla.

const CLAVE_AVISO_ORG = 'valia:cambio-organizacion';

function nombreOrganizacion(o) {
  return o.razonSocial || o.nombre || 'Organización';
}

function montarSelectorOrganizacion(contenedor, usuario) {
  const organizaciones = organizacionesDe(usuario);
  if (!contenedor || organizaciones.length < 2) return;

  const UI = window.ValiaUI;
  const activa = usuario.organizacionId || (organizaciones.find(o => nombreOrganizacion(o) === usuario.organizacion) || {}).id;

  const grupo = document.createElement('div');
  grupo.className = 'user-dropdown-orgs';
  grupo.setAttribute('role', 'group');
  grupo.setAttribute('aria-label', 'Organización activa');

  const rotulo = document.createElement('span');
  rotulo.className = 'user-dropdown-rotulo';
  rotulo.textContent = 'Organización activa';
  grupo.appendChild(rotulo);

  const botones = organizaciones.map(org => {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'user-dropdown-item user-dropdown-org-opcion';
    boton.setAttribute('role', 'menuitemradio');
    const esActiva = org.id === activa;
    boton.setAttribute('aria-checked', String(esActiva));
    boton.dataset.organizacionId = org.id;
    boton.disabled = false;

    const texto = document.createElement('span');
    texto.textContent = nombreOrganizacion(org);
    boton.append(UI.nodoIcono('edificio'), texto);
    if (esActiva) boton.append(UI.nodoIcono('check', 'marca-activa'));

    boton.addEventListener('click', () => {
      if (!esActiva) cambiarOrganizacion(org, grupo);
    });
    grupo.appendChild(boton);
    return boton;
  });

  const separador = document.createElement('div');
  separador.className = 'user-dropdown-separator';
  contenedor.replaceChildren(grupo, separador);
  return botones;
}

async function cambiarOrganizacion(org, grupo) {
  const UI = window.ValiaUI;
  const botones = grupo.querySelectorAll('button');
  botones.forEach(b => { b.disabled = true; });
  grupo.setAttribute('aria-busy', 'true');

  try {
    const res = await fetch('/api/auth/organizacion-activa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizacionId: org.id }),
      sinAviso403: true
    });
    const datos = await res.json().catch(() => null);

    if (res.status === 404 || res.status === 405) {
      // Servidor sin la ruta (una versión anterior del backend): el selector no tiene sentido, se retira.
      grupo.parentElement?.replaceChildren();
      UI?.toast('El cambio de organización aún no está disponible.', 'info', { clave: 'org' });
      return;
    }
    if (!res.ok) {
      UI?.toast(window.ValiaApi.mensajeDe(datos, 'No se pudo cambiar de organización. Inténtalo de nuevo.'), 'error', { clave: 'org' });
      botones.forEach(b => { b.disabled = false; });
      return;
    }

    try { sessionStorage.setItem(CLAVE_AVISO_ORG, nombreOrganizacion(org)); } catch { /* sin almacenamiento */ }
    // El detalle de una planilla pertenece a la organización anterior: se vuelve al historial.
    if (document.body.dataset.pagina === 'revision') location.assign('/dashboard.html');
    else location.reload();
  } catch {
    UI?.toast('No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.', 'error', { clave: 'org' });
    botones.forEach(b => { b.disabled = false; });
  } finally {
    grupo.removeAttribute('aria-busy');
  }
}

function avisarCambioOrganizacion() {
  let nombre = null;
  try {
    nombre = sessionStorage.getItem(CLAVE_AVISO_ORG);
    sessionStorage.removeItem(CLAVE_AVISO_ORG);
  } catch { /* sin almacenamiento */ }
  if (nombre) window.ValiaUI?.toast(`Organización activa: ${nombre}`, 'success', { clave: 'org', duracion: 4000 });
}

// ------------------------------------------------------------ menú de usuario

function crearMenuUsuario(usuario) {
  const root = document.getElementById('user-menu-root');
  if (!root) return;

  const UI = window.ValiaUI;
  const nombre = usuario?.nombre || 'Usuario VALIA';
  const organizacion = usuario?.organizacion || 'Organización';
  const email = usuario?.email || '';
  const rol = Array.isArray(usuario?.roles) && usuario.roles.length ? etiquetaRol(usuario.roles[0]) : '';

  root.innerHTML = `
    <div class="user-menu">
      <button
        id="user-menu-button"
        class="user-menu-button"
        type="button"
        aria-haspopup="menu"
        aria-expanded="false"
        aria-controls="user-dropdown"
        aria-label="Cuenta de ${escapeHtml(nombre)}"
      >
        <span class="user-avatar" aria-hidden="true">${escapeHtml(iniciales(nombre))}</span>
        <span class="user-summary">
          <strong>${escapeHtml(nombre)}</strong>
          <small>${escapeHtml(organizacion)}</small>
        </span>
        ${UI.icono('chevron', 'user-chevron')}
      </button>

      <div id="user-dropdown" class="user-dropdown" role="menu" inert>
        <div class="user-dropdown-heading">
          <strong>${escapeHtml(nombre)}</strong>
          <small>${escapeHtml(email)}</small>
          <small class="user-dropdown-org">${UI.icono('edificio', 's')}<span>${escapeHtml(organizacion)}</span></small>
          ${rol ? `<span class="chip ${esAuditor(usuario) ? 'info' : ''}">${escapeHtml(rol)}</span>` : ''}
        </div>

        <div class="user-dropdown-separator"></div>

        <div id="user-orgs-root"></div>

        <div class="user-dropdown-tema">
          <span>Tema</span>
          <div data-selector-tema></div>
        </div>

        <div class="user-dropdown-separator"></div>

        <a class="user-dropdown-item" href="/profile.html" role="menuitem">
          ${UI.icono('usuario')}
          <span>Mi perfil</span>
        </a>

        <button id="logout" class="user-dropdown-item user-dropdown-logout" type="button" role="menuitem">
          ${UI.icono('salir')}
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  `;

  window.ValiaTema?.montar(root.querySelector('[data-selector-tema]'));
  montarSelectorOrganizacion(document.getElementById('user-orgs-root'), usuario);

  const button = document.getElementById('user-menu-button');
  const dropdown = document.getElementById('user-dropdown');
  const logout = document.getElementById('logout');

  const fijar = abierto => {
    if (!button || !dropdown) return;
    dropdown.classList.toggle('abierto', abierto);
    dropdown.inert = !abierto;
    button.setAttribute('aria-expanded', String(abierto));
    button.classList.toggle('open', abierto);
  };

  button?.addEventListener('click', e => {
    e.stopPropagation();
    fijar(!dropdown.classList.contains('abierto'));
  });

  dropdown?.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => fijar(false));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && dropdown.classList.contains('abierto')) {
      fijar(false);
      button.focus();
    }
  });

  logout?.addEventListener('click', async () => {
    logout.disabled = true;
    const texto = logout.querySelector('span');
    if (texto) texto.textContent = 'Cerrando sesión…';
    try { sessionStorage.removeItem(CLAVE_AUDITOR); } catch { /* sin almacenamiento */ }

    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      location.href = '/login.html';
    }
  });
}

// ------------------------------------------------------------ sesión lista
// Las páginas que piden datos esperan a conocer el rol: el auditor consulta
// /api/auditoria/* y la empresa /api/planillas*; ninguno debe tocar las rutas del otro.
// Se resuelve con el usuario, o con null si no hay sesión (en ese caso ya se redirige).
let resolverListo;
const listo = new Promise(resolver => { resolverListo = resolver; });

window.ValiaAuth = { esAuditor, esAdmin, organizacionesDe, etiquetaRol, sesionExpirada, avisoSinPermiso, iniciales, listo, ROLES: ROLES_VALIA };

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();

    if (res.ok && data.usuario) {
      const sesion = normalizarSesion(data);
      window.valiaUsuario = sesion;
      window.ValiaApi?.fijarToken(data.csrfToken || data.usuario.csrfToken); // el backend actual no usa CSRF: sin token no se envía nada
      // Un fallo al pintar el menú o el modo auditor NO debe dejar a las páginas esperando
      // eternamente la sesión (la promesa `listo` se resolvía a null y la página quedaba vacía).
      for (const paso of [encaminarPorRol, crearMenuUsuario, avisarCambioOrganizacion]) {
        try { paso(sesion); } catch (error) { console.error('VALIA: no se pudo preparar la interfaz de sesión.', error); }
      }
      resolverListo(sesion);
      document.dispatchEvent(new CustomEvent('valia:user-ready', {
        detail: sesion
      }));
      return;
    }
  } catch (_) {
    // El wrapper de fetch redirige automáticamente si la sesión expiró.
  }
  resolverListo(null);
  document.dispatchEvent(new CustomEvent('valia:sin-sesion'));
});
