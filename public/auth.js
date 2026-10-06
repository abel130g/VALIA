// ============================================================
// VALIA · Sesión y menú de usuario
// ============================================================
const fetchOriginal = window.fetch.bind(window);

function mostrarAvisoAcceso(mensaje) {
  let aviso = document.getElementById('global-access-notice');
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.id = 'global-access-notice';
    aviso.className = 'global-access-notice';
    aviso.setAttribute('role', 'alert');
    aviso.innerHTML = `
      <span class="global-access-icon" aria-hidden="true">!</span>
      <span class="global-access-copy"></span>
      <button type="button" class="global-access-close" aria-label="Cerrar aviso">×</button>
    `;
    document.body.appendChild(aviso);
    aviso.querySelector('.global-access-close')?.addEventListener('click', () => aviso.remove());
  }

  const copy = aviso.querySelector('.global-access-copy');
  if (copy) copy.textContent = mensaje;
  aviso.classList.add('visible');

  clearTimeout(window.__valiaAccessNoticeTimer);
  window.__valiaAccessNoticeTimer = setTimeout(() => aviso?.remove(), 5500);
}

window.fetch = async (...args) => {
  const res = await fetchOriginal(...args);

  if (res.status === 401) {
    const destino = encodeURIComponent(location.pathname + location.search);
    location.replace(`/login.html?motivo=sesion-expirada&volver=${destino}`);
    throw new Error('Sesión expirada');
  }

  if (res.status === 403) {
    mostrarAvisoAcceso('No tienes permisos para realizar esta acción con tu rol actual.');
  }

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

function crearMenuUsuario(usuario) {
  const root = document.getElementById('user-menu-root');
  if (!root) return;

  const nombre = usuario?.nombre || 'Usuario VALIA';
  const organizacion = usuario?.organizacion || 'Organización';
  const email = usuario?.email || '';

  root.innerHTML = `
    <div class="user-menu">
      <button
        id="user-menu-button"
        class="user-menu-button"
        type="button"
        aria-haspopup="menu"
        aria-expanded="false"
        aria-controls="user-dropdown"
      >
        <span class="user-avatar" aria-hidden="true">${escapeHtml(iniciales(nombre))}</span>
        <span class="user-summary">
          <strong>${escapeHtml(nombre)}</strong>
          <small>${escapeHtml(organizacion)}</small>
        </span>
        <svg class="user-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>

      <div id="user-dropdown" class="user-dropdown" role="menu" hidden>
        <div class="user-dropdown-heading">
          <span class="user-dropdown-label">CUENTA</span>
          <strong>${escapeHtml(nombre)}</strong>
          <small>${escapeHtml(email)}</small>
        </div>

        <a class="user-dropdown-item" href="/profile.html" role="menuitem">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <circle cx="12" cy="8" r="4"></circle>
            <path d="M4 21a8 8 0 0 1 16 0"></path>
          </svg>
          <span>Mi perfil</span>
        </a>

        <div class="user-dropdown-separator"></div>

        <button id="logout" class="user-dropdown-item user-dropdown-logout" type="button" role="menuitem">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M10 17l5-5-5-5"></path>
            <path d="M15 12H3"></path>
            <path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"></path>
          </svg>
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  `;

  const button = document.getElementById('user-menu-button');
  const dropdown = document.getElementById('user-dropdown');
  const logout = document.getElementById('logout');

  const cerrar = () => {
    if (!button || !dropdown) return;
    dropdown.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.classList.remove('open');
  };

  const alternar = () => {
    if (!button || !dropdown) return;
    const abrir = dropdown.hidden;
    dropdown.hidden = !abrir;
    button.setAttribute('aria-expanded', String(abrir));
    button.classList.toggle('open', abrir);
  };

  button?.addEventListener('click', e => {
    e.stopPropagation();
    alternar();
  });

  dropdown?.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', cerrar);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') cerrar();
  });

  logout?.addEventListener('click', async () => {
    logout.disabled = true;
    const texto = logout.querySelector('span');
    if (texto) texto.textContent = 'Cerrando sesión…';

    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      location.href = '/login.html';
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();

    if (res.ok && data.usuario) {
      window.valiaUsuario = data.usuario;
      crearMenuUsuario(data.usuario);
      document.dispatchEvent(new CustomEvent('valia:user-ready', {
        detail: data.usuario
      }));
    }
  } catch (_) {
    // El wrapper de fetch redirige automáticamente si la sesión expiró.
  }
});
