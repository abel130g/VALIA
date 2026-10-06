const $ = id => document.getElementById(id);

function iniciales(nombre) {
  const partes = String(nombre || 'Usuario').trim().split(/\s+/).filter(Boolean);
  return partes.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'U';
}

function etiquetaRol(rol) {
  const etiquetas = {
    ELABORADOR_EMPRESA: 'Elaborador de planillas',
    ADMIN_EMPRESA: 'Administrador de empresa',
    OPERADOR_CSS: 'Operador CSS',
    AUDITOR_CSS: 'Auditor CSS',
    ADMIN_SEGURIDAD_CSS: 'Administrador de seguridad CSS'
  };
  return etiquetas[rol] || rol;
}

function renderizar(usuario) {
  $('profile-avatar').textContent = iniciales(usuario.nombre);
  $('profile-name').textContent = usuario.nombre || 'Usuario VALIA';
  $('profile-email').textContent = usuario.email || '—';
  $('profile-organization').textContent = usuario.organizacion || '—';

  const roles = Array.isArray(usuario.roles) ? usuario.roles : [];
  $('profile-roles').innerHTML = '';

  if (roles.length === 0) {
    $('profile-roles').textContent = 'Sin rol asignado';
    return;
  }

  for (const rol of roles) {
    const chip = document.createElement('span');
    chip.className = 'profile-role-chip';
    chip.textContent = etiquetaRol(rol);
    $('profile-roles').appendChild(chip);
  }
}

document.addEventListener('valia:user-ready', event => {
  renderizar(event.detail);
});

document.addEventListener('DOMContentLoaded', () => {
  if (window.valiaUsuario) renderizar(window.valiaUsuario);
});
