const $ = id => document.getElementById(id);

function status(mensaje, tipo = '') {
  const el = $('status');
  el.hidden = !mensaje;
  el.className = 'status login-status ' + tipo;
  el.textContent = mensaje;
}

function setSubmitting(activo) {
  const btn = $('submit');
  btn.disabled = activo;
  btn.setAttribute('aria-busy', String(activo));
  const texto = btn.querySelector('.login-submit-text');
  if (texto) texto.textContent = activo ? 'Verificando…' : 'Entrar a VALIA';

  // Indicador de trabajo dentro del botón (reemplaza a la flecha mientras se verifica).
  const flecha = btn.querySelector('.flecha');
  let giro = btn.querySelector('.giro');
  if (activo && !giro) {
    giro = document.createElement('span');
    giro.className = 'giro';
    giro.setAttribute('aria-hidden', 'true');
    btn.appendChild(giro);
  }
  if (!activo && giro) giro.remove();
  if (flecha) flecha.toggleAttribute('hidden', activo);
}

/** Sacudida breve del formulario cuando las credenciales fallan. */
function sacudir() {
  if (window.ValiaUI) window.ValiaUI.animarClase($('login-caja'), 'sacude');
}

const params = new URLSearchParams(location.search);
const motivo = params.get('motivo');
const volver = params.get('volver');

if (motivo === 'sesion-expirada') {
  status('Tu sesión expiró. Inicia sesión nuevamente para continuar.', 'warning');
}

// Mostrar/ocultar contraseña sin alterar el valor ingresado.
$('toggle-password').addEventListener('click', () => {
  const input = $('password');
  const mostrar = input.type === 'password';
  input.type = mostrar ? 'text' : 'password';
  $('toggle-password-icono').setAttribute('href', `assets/icons.svg#${mostrar ? 'ojo-cerrado' : 'ojo'}`);
  $('toggle-password').setAttribute('aria-pressed', String(mostrar));
  $('toggle-password').setAttribute(
    'aria-label',
    mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña'
  );
  input.focus();
});

// Si ya existe una sesión válida, ir directamente al inicio.
fetch('/api/auth/me')
  .then(r => {
    if (r.ok) location.replace('/index.html');
  })
  .catch(() => {
    // El formulario sigue disponible si el servidor aún no responde.
  });

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();

  const emailInput = $('email');
  const passwordInput = $('password');
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || !password) {
    status('Ingresa tu correo y contraseña para continuar.', 'error');
    sacudir();
    (!email ? emailInput : passwordInput).focus();
    return;
  }

  if (!emailInput.checkValidity()) {
    status('Ingresa un correo electrónico válido.', 'error');
    sacudir();
    emailInput.focus();
    return;
  }

  setSubmitting(true);
  status('');

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      throw new Error(data?.mensaje || 'No se pudo iniciar sesión.');
    }

    const nombre = data?.usuario?.nombre;
    status(nombre ? `Bienvenido, ${nombre}. Abriendo VALIA…` : 'Acceso correcto. Abriendo VALIA…', 'success');

    setTimeout(() => {
      const destino = volver && volver.startsWith('/') ? volver : '/index.html';
      location.replace(destino);
    }, 350);
  } catch (error) {
    status(error instanceof Error ? error.message : 'No se pudo iniciar sesión.', 'error');
    setSubmitting(false);
    sacudir();
    passwordInput.select();
  }
});
