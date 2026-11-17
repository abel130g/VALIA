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

function avisoSinPermiso() {
  window.ValiaUI?.toast('No tienes permisos para realizar esta acción con tu rol actual.', 'warning', { clave: 'sin-permiso' });
}

window.fetch = async (...args) => {
  const res = await fetchOriginal(...args);

  if (res.status === 401) {
    sesionExpirada();
    throw new Error('Sesión expirada');
  }

  if (res.status === 403) avisoSinPermiso();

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

  const pagina = document.body.dataset.pagina;
  if (auditor && pagina === 'carga') location.replace('/dashboard.html');
  if (!auditor && pagina === 'bitacora') location.replace('/dashboard.html');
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
          ${rol ? `<span class="chip ${esAuditor(usuario) ? 'info' : ''}">${escapeHtml(rol)}</span>` : ''}
        </div>

        <div class="user-dropdown-separator"></div>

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

window.ValiaAuth = { esAuditor, etiquetaRol, sesionExpirada, avisoSinPermiso, iniciales, listo, ROLES: ROLES_VALIA };

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();

    if (res.ok && data.usuario) {
      window.valiaUsuario = data.usuario;
      encaminarPorRol(data.usuario);
      crearMenuUsuario(data.usuario);
      resolverListo(data.usuario);
      document.dispatchEvent(new CustomEvent('valia:user-ready', {
        detail: data.usuario
      }));
      return;
    }
  } catch (_) {
    // El wrapper de fetch redirige automáticamente si la sesión expiró.
  }
  resolverListo(null);
});
