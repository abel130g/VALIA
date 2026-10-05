const $ = id => document.getElementById(id);

function status(mensaje, tipo = '') {
  const el = $('status');
  el.hidden = !mensaje;
  el.className = 'status ' + tipo;
  el.textContent = mensaje;
}

// Si ya hay sesión, ir directo al inicio
fetch('/api/auth/me').then(r => {
  if (r.ok) location.href = '/index.html';
});

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();

  const email = $('email').value.trim();
  const password = $('password').value;

  if (!email || !password) {
    return status('Ingresa correo y contraseña.', 'error');
  }

  $('submit').disabled = true;
  $('submit').textContent = 'Entrando…';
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

    status('Acceso correcto. Redirigiendo…', 'success');
    setTimeout(() => {
      location.href = '/index.html';
    }, 500);

  } catch (error) {
    status(error.message, 'error');
    $('submit').disabled = false;
    $('submit').textContent = 'Entrar';
  }
});