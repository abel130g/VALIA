const $ = id => document.getElementById(id);

// El backend bloquea 5 intentos fallidos por correo e IP hasta que termina una ventana de 15 minutos
// (seguridadRepository.ts, persistente en base). Su 429 solo trae `mensaje`: sin Retry-After ni
// `reintentarEnSegundos`, así que no hay cuenta regresiva. Si algún día los envía, se usan (ver mostrarBloqueo).
// Un usuario desactivado o sin organización recibe el mismo 401 genérico que una clave errónea.
const BLOQUEO_MAXIMO_MIN = 15;
const BLOQUEO_INTENTOS = 5;

let bloqueadoHasta = 0;   // marca de tiempo (ms) hasta la que el acceso está bloqueado
let temporizador = null;
let enviando = false;

function status(mensaje, tipo = '') {
  const el = $('status');
  el.hidden = !mensaje;
  el.className = 'status login-status ' + tipo;
  el.replaceChildren();
  if (mensaje) el.textContent = mensaje;
}

function plural(n, uno, varios) {
  return `${n} ${n === 1 ? uno : varios}`;
}

function formatoCuenta(segundos) {
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Segundos de espera que informa el servidor: cuerpo `reintentarEnSegundos` o cabecera Retry-After. */
function segundosDeEspera(res, data) {
  const delCuerpo = Number(data?.reintentarEnSegundos);
  if (Number.isFinite(delCuerpo) && delCuerpo > 0) return Math.ceil(delCuerpo);

  const cabecera = res.headers.get('Retry-After');
  if (cabecera) {
    const segundos = Number(cabecera);
    if (Number.isFinite(segundos) && segundos > 0) return Math.ceil(segundos);
    const fecha = Date.parse(cabecera);
    if (!Number.isNaN(fecha) && fecha > Date.now()) return Math.ceil((fecha - Date.now()) / 1000);
  }
  return null;
}

function detenerCuenta() {
  clearInterval(temporizador);
  temporizador = null;
}

function actualizarBoton() {
  const btn = $('submit');
  const bloqueado = bloqueadoHasta > Date.now();
  btn.disabled = enviando || bloqueado;
  btn.toggleAttribute('data-bloqueado', bloqueado);
}

/**
 * Bloqueo temporal por intentos fallidos (429). Con tiempo conocido muestra una cuenta regresiva
 * y deshabilita el botón; sin él (backend actual) pide esperar unos minutos y no inventa un plazo.
 */
function mostrarBloqueo(segundos) {
  detenerCuenta();
  const el = $('status');
  el.hidden = false;
  el.className = 'status login-status warning bloqueo';
  el.replaceChildren();

  const titulo = document.createElement('strong');
  titulo.textContent = 'Acceso bloqueado temporalmente';
  const detalle = document.createElement('span');
  el.append(titulo, detalle);

  if (!segundos) {
    bloqueadoHasta = 0;
    detalle.textContent = `Hubo demasiados intentos fallidos. Espera unos minutos (hasta ${BLOQUEO_MAXIMO_MIN}) antes de volver a intentarlo.`;
    actualizarBoton();
    return;
  }

  bloqueadoHasta = Date.now() + segundos * 1000;
  const cuenta = document.createElement('span');
  cuenta.className = 'bloqueo-cuenta';
  cuenta.setAttribute('aria-hidden', 'true'); // evita anunciar cada segundo
  const lector = document.createElement('span');
  lector.className = 'sr-only';
  detalle.append('Hubo demasiados intentos fallidos. Podrás intentarlo de nuevo en ', cuenta, lector, '.');

  let minutoAnunciado = -1;
  const pintar = () => {
    const restante = Math.max(0, Math.ceil((bloqueadoHasta - Date.now()) / 1000));
    cuenta.textContent = formatoCuenta(restante);
    const minutos = Math.ceil(restante / 60);
    if (minutos !== minutoAnunciado) {
      minutoAnunciado = minutos;
      lector.textContent = ` (${plural(minutos, 'minuto', 'minutos')})`;
    }
    if (restante > 0) return;

    detenerCuenta();
    bloqueadoHasta = 0;
    actualizarBoton();
    status('Ya puedes intentar iniciar sesión de nuevo.', 'success');
  };

  pintar();
  actualizarBoton();
  temporizador = setInterval(pintar, 1000);
}

function setSubmitting(activo) {
  enviando = activo;
  const btn = $('submit');
  actualizarBoton();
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

/** Texto para el usuario según el código HTTP y el `codigo` del cuerpo (contrato S8, sección 2). */
function mensajeDeFallo(estado, data) {
  const propio = window.ValiaApi ? window.ValiaApi.mensajeDe(data, '') : '';

  if (estado === 401) {
    const base = propio || 'Correo o contraseña incorrectos.';
    const restantes = Number(data?.intentosRestantes);
    if (Number.isInteger(restantes) && restantes >= 0 && restantes <= BLOQUEO_INTENTOS) {
      return `${base} ${restantes === 0
        ? 'El siguiente intento fallido bloqueará el acceso temporalmente.'
        : `Te ${restantes === 1 ? 'queda 1 intento' : `quedan ${restantes} intentos`} antes de un bloqueo temporal.`}`;
    }
    return base;
  }

  if (estado === 403) {
    if (data?.codigo === 'USUARIO_INACTIVO') return 'Tu usuario está desactivado. Contacta al administrador de tu organización para volver a acceder.';
    if (data?.codigo === 'SIN_ORGANIZACION_ACTIVA') return 'Tu usuario no tiene una organización activa. Contacta al administrador de tu organización.';
    return propio || 'No tienes permiso para iniciar sesión con esta cuenta.';
  }

  if (estado === 400) return propio || 'Revisa el correo y la contraseña e inténtalo de nuevo.';
  if (estado >= 500) return 'Ocurrió un problema inesperado en VALIA. Inténtalo de nuevo en unos minutos.';
  return propio || 'No se pudo iniciar sesión.';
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

  if (bloqueadoHasta > Date.now()) return; // la cuenta regresiva sigue visible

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

    if (res.status === 429) {
      mostrarBloqueo(segundosDeEspera(res, data));
      setSubmitting(false);
      sacudir();
      return;
    }

    if (!res.ok) {
      throw Object.assign(new Error(mensajeDeFallo(res.status, data)), { tipo: res.status === 403 ? 'warning' : 'error' });
    }

    const nombre = data?.usuario?.nombre;
    status(nombre ? `Bienvenido, ${nombre}. Abriendo VALIA…` : 'Acceso correcto. Abriendo VALIA…', 'success');

    setTimeout(() => {
      const destino = volver && volver.startsWith('/') ? volver : '/index.html';
      location.replace(destino);
    }, 350);
  } catch (error) {
    const sinConexion = error instanceof TypeError;
    status(
      sinConexion
        ? 'No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.'
        : error instanceof Error ? error.message : 'No se pudo iniciar sesión.',
      error.tipo || 'error'
    );
    setSubmitting(false);
    sacudir();
    passwordInput.select();
  }
});
