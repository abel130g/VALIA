// ============================================================
// fetch con manejo de sesión expirada
// ============================================================
const fetchOriginal = window.fetch.bind(window);

window.fetch = async (...args) => {
  const res = await fetchOriginal(...args);

  if (res.status === 401) {
    location.href = '/login.html';
    throw new Error('Sesión expirada');
  }

  return res;
};

// ============================================================
// Mostrar usuario + botón de logout
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  const header = document.querySelector('header');
  if (header) {
    const bloque = document.createElement('div');
    bloque.className = 'header-user';
    bloque.innerHTML = `
      <span id="usuario-nombre"></span>
      <button id="logout" type="button" class="logout">Salir</button>
    `;
    header.appendChild(bloque);
  }

  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const data = await res.json();
      const span = document.getElementById('usuario-nombre');
      if (span && data.usuario) {
        span.textContent = data.usuario.nombre;
      }
    }
  } catch (e) {
    // Si falla, el wrapper ya redirige a login
  }

  const btn = document.getElementById('logout');
  if (btn) {
    btn.addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      location.href = '/login.html';
    });
  }
});