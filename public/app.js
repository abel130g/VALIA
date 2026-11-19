// Servir public/ desde la misma API permite usar una URL relativa sin CORS.
const ENDPOINT = '/api/planillas';
const MAX_BYTES = 15 * 1024 * 1024;
const TIEMPO_MAXIMO_MS = 120000;
const $ = id => document.getElementById(id);
const UI = window.ValiaUI;

let selected = null;
let busy = false;

function status(message, kind = '') {
  $('status').hidden = !message;
  $('status').className = 'status ' + kind;
  $('status').textContent = message;
}

function clearSelection() {
  selected = null;
  $('file').value = '';
  $('selection').hidden = true;
  $('submit').disabled = true;
  ocultarAvisoReemplazo();
}

// ============================================================
// REEMPLAZO (PB-12)
// El backend reemplaza una planilla de la misma organización con el mismo nombre de
// archivo (sin distinguir mayúsculas) en estado pendiente, corregida o COMPLETADA
// (buscarPlanillaReemplazable en planillaAppRepository.ts). Si la anterior no se
// puede borrar (p. ej. integridad alterada), se conserva y no hay reemplazo.
// El frontend:
//  1. avisa ANTES de enviar, con la lista de «Mis planillas»;
//  2. lo confirma DESPUÉS con lo que informa el servidor: `reemplazoDe` en el JSON 422 o la
//     cabecera `X-Planilla-Reemplazada` en la descarga directa (solo vienen si el reemplazo
//     se hizo). Solo si el campo falta (backend anterior) consulta la bitácora de la planilla
//     nueva (PLANILLA_REEMPLAZADA) como respaldo.
// ============================================================

const ESTADOS_REEMPLAZABLES = new Set(['pendiente', 'corregida', 'completada']);
let consultaReemplazo = 0;
let previaDetectada = null; // planilla que el aviso previo dijo que se reemplazaría (si la hay)

function ocultarAvisoReemplazo() {
  consultaReemplazo++;
  previaDetectada = null;
  $('aviso-reemplazo').hidden = true;
}

function fechaLegible(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-PA', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Planilla en revisión que esta carga reemplazaría, o null. Nunca lanza. */
async function buscarReemplazable(nombre) {
  try {
    const res = await fetch(ENDPOINT, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const datos = await res.json();
    const lista = Array.isArray(datos && datos.planillas) ? datos.planillas : [];
    const clave = String(nombre || '').toLowerCase();
    const candidatas = lista
      .filter(p => p && String(p.nombreArchivo || '').toLowerCase() === clave && ESTADOS_REEMPLAZABLES.has(p.estado))
      .sort((a, b) => String(b.fechaCarga || '').localeCompare(String(a.fechaCarga || '')));
    return candidatas[0] || null;
  } catch {
    return null;
  }
}

async function avisarReemplazo(file) {
  const turno = ++consultaReemplazo;
  const previa = await buscarReemplazable(file.name);
  if (turno !== consultaReemplazo || selected !== file) return; // el usuario ya cambió de archivo
  if (!previa) return;

  previaDetectada = previa;
  const cuando = fechaLegible(previa.fechaCarga);
  const completada = previa.estado === 'completada';
  const estado = completada ? 'completada' : previa.estado === 'corregida' ? 'corregida' : 'pendiente de revisión';
  $('aviso-reemplazo-texto').textContent =
    `Ya tienes «${previa.nombreArchivo}» ${estado}${cuando ? ` (cargada el ${cuando})` : ''}. ` +
    (completada
      ? 'Esa planilla ya generó su archivo Excel SIPE. Al enviar este archivo, la planilla completada y su registro en VALIA se eliminan y esta ocupa su lugar (el Excel que ya descargaste no cambia). '
      : 'Al enviar este archivo, la versión anterior y sus correcciones se eliminan y esta ocupa su lugar. ') +
    'Su actividad se conserva en la bitácora. Si no quieres reemplazarla, cambia el nombre del archivo.';
  $('aviso-reemplazo').hidden = false;
}

/**
 * ¿La carga reemplazó a otra planilla? Respaldo para un backend que no informa `reemplazoDe`
 * ni `X-Planilla-Reemplazada`: lo dice la bitácora de la nueva. null si no se pudo saber.
 */
async function confirmarReemplazo(id) {
  if (!id) return null;
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(id)}/eventos`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const datos = await res.json();
    const eventos = Array.isArray(datos && datos.eventos) ? datos.eventos : [];
    return eventos.some(e => e && (e.tipo_evento || e.tipoEvento) === 'PLANILLA_REEMPLAZADA');
  } catch {
    return null;
  }
}

/** `previa`: la planilla que el aviso previo anticipó, si coincide con la reemplazada (para decir su estado). */
function avisoReemplazo(nombre, previa) {
  const caja = document.createElement('div');
  caja.className = 'aviso resultado-aviso aviso-reemplazo';
  caja.setAttribute('role', 'note');
  const cuerpo = document.createElement('div');
  const titulo = document.createElement('strong');
  titulo.textContent = 'Esta carga reemplazó a la versión anterior';
  const linea = document.createElement('p');
  const estadoPrevio = previa && previa.estado === 'completada' ? ' ya completada' : previa ? ' en revisión' : '';
  linea.textContent = `Había una planilla «${nombre}»${estadoPrevio}: se eliminó y esta ocupa su lugar. Su actividad se conserva en la bitácora.`;
  cuerpo.append(titulo, linea);
  caja.append(UI.nodoIcono('info'), cuerpo);
  return caja;
}

function extension(nombre) {
  const m = /\.([a-z0-9]+)$/i.exec(nombre || '');
  return m ? m[1].toLowerCase() : '';
}

function tamanoLegible(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('es', { maximumFractionDigits: 1 })} MB`;
  return `${(bytes / 1024).toLocaleString('es', { maximumFractionDigits: 1 })} KB`;
}

function choose(files) {
  if (busy) return;
  clearSelection();
  status('');
  if (!files.length) return;
  if (files.length !== 1) return status('Selecciona un solo archivo por envío.', 'error');
  const file = files[0];
  if (!/\.(csv|xls|xlsx|pdf)$/i.test(file.name)) return status('Formato no admitido. Selecciona un archivo CSV, XLS, XLSX o PDF.', 'error');
  if (file.size > MAX_BYTES) return status('El archivo supera el máximo de 15 MB. Selecciona uno más pequeño.', 'error');
  if (!file.size) return status('El archivo está vacío. Selecciona una planilla con contenido.', 'error');
  selected = file;
  const ext = extension(file.name);
  $('file-type').textContent = ext.toUpperCase();
  $('file-type').dataset.tipo = ext;
  $('file-name').textContent = file.name;
  $('file-size').textContent = `${tamanoLegible(file.size)} · Listo para enviar`;
  $('selection').hidden = false;
  $('submit').disabled = false;
  avisarReemplazo(file);
}

$('file').addEventListener('change', event => choose(Array.from(event.target.files)));
$('remove').addEventListener('click', () => { clearSelection(); status(''); $('file').focus(); });

for (const name of ['dragenter', 'dragover']) $('dropzone').addEventListener(name, event => { event.preventDefault(); if (!busy) $('dropzone').classList.add('drag'); });
for (const name of ['dragleave', 'drop']) $('dropzone').addEventListener(name, event => { event.preventDefault(); $('dropzone').classList.remove('drag'); });
$('dropzone').addEventListener('drop', event => choose(Array.from(event.dataTransfer.files)));

// ============================================================
// PROCESO DE CARGA
// Etapa 1 (subida): porcentaje real del envío del archivo.
// Etapa 2 (validación): indeterminada. Se describe lo que VALIA hace,
// sin inventar un porcentaje que el servidor no informa.
// ============================================================

const PASOS_VALIDACION = [
  'Leyendo el archivo.',
  'Registrando la huella de integridad.',
  'Validando documentos y números de Seguro Social.',
  'Revisando las cuotas de la CSS.',
  'Los archivos grandes pueden tardar hasta dos minutos.'
];

let rotacion = null;

function mostrarVista(vista) {
  $('upload-form').hidden = vista !== 'formulario';
  $('proceso').hidden = vista !== 'proceso';
  $('resultado').hidden = vista !== 'resultado';
}

function marcarPaso(actual) {
  const orden = ['subida', 'validacion', 'resultado'];
  const i = orden.indexOf(actual);
  document.querySelectorAll('.proceso-pasos li').forEach(li => {
    const j = orden.indexOf(li.dataset.paso);
    li.classList.toggle('hecho', j < i);
    li.classList.toggle('activo', j === i);
  });
}

function detalleProceso(texto) {
  const el = $('proceso-detalle');
  el.textContent = texto;
  UI.animarClase(el, 'cambia');
}

function etapaSubida() {
  mostrarVista('proceso');
  marcarPaso('subida');
  $('proceso-titulo').textContent = 'Subiendo archivo';
  $('proceso-detalle').textContent = 'Enviando tu planilla a VALIA.';
  const barra = $('proceso-barra');
  barra.classList.remove('indeterminado');
  barra.setAttribute('aria-valuenow', '0');
  barra.firstElementChild.style.transform = 'scaleX(0)';
}

function avanceSubida(fraccion) {
  const barra = $('proceso-barra');
  const pct = Math.round(fraccion * 100);
  barra.setAttribute('aria-valuenow', String(pct));
  barra.firstElementChild.style.transform = `scaleX(${fraccion})`;
  $('proceso-detalle').textContent = `${pct} % enviado`;
}

function etapaValidacion() {
  if (rotacion) return;
  marcarPaso('validacion');
  $('proceso-titulo').textContent = 'Validando la planilla';
  const barra = $('proceso-barra');
  barra.firstElementChild.style.transform = '';
  barra.classList.add('indeterminado');
  barra.removeAttribute('aria-valuenow');
  barra.setAttribute('aria-label', 'Validación en curso');

  let i = 0;
  detalleProceso(PASOS_VALIDACION[0]);
  rotacion = setInterval(() => {
    if (i >= PASOS_VALIDACION.length - 1) { clearInterval(rotacion); return; }
    i += 1;
    detalleProceso(PASOS_VALIDACION[i]);
  }, 3800);
}

function detenerRotacion() {
  clearInterval(rotacion);
  rotacion = null;
}

/** Envía el archivo con XMLHttpRequest para conocer el avance real de la subida. */
function enviar(archivo) {
  return new Promise((resolver, rechazar) => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', ENDPOINT);
    xhr.responseType = 'blob';
    // Mismo token CSRF que usa el resto de la API (api.js). Sin token (backend actual) no se envía nada.
    const tokenCsrf = window.ValiaApi && window.ValiaApi.obtenerToken();
    if (tokenCsrf) xhr.setRequestHeader(window.ValiaApi.CABECERA, tokenCsrf);
    xhr.timeout = TIEMPO_MAXIMO_MS;

    xhr.upload.addEventListener('progress', e => { if (e.lengthComputable) avanceSubida(e.loaded / e.total); });
    xhr.upload.addEventListener('load', etapaValidacion);

    xhr.addEventListener('load', () => resolver(xhr));
    xhr.addEventListener('error', () => rechazar(new TypeError('red')));
    xhr.addEventListener('timeout', () => rechazar(Object.assign(new Error('timeout'), { name: 'AbortError' })));
    xhr.addEventListener('abort', () => rechazar(Object.assign(new Error('abort'), { name: 'AbortError' })));
    xhr.send(cuerpo);
  });
}

async function leerJSON(xhr) {
  try {
    return JSON.parse(await xhr.response.text());
  } catch {
    return null;
  }
}

function descargarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nombre;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================
// RESULTADO
// ============================================================

function enlace(texto, href, clase) {
  const a = document.createElement('a');
  a.className = clase;
  a.href = href;
  a.textContent = texto;
  return a;
}

/**
 * Problemas de la planilla entera (PB-19 / HU-02; hoy, el período que falta en un PDF).
 * No bloquean la descarga: se avisan sin cambiar el resultado.
 * - 422: el JSON trae `problemasPlanilla: [{ campo, mensaje }]`.
 * - Descarga directa: solo llega la cantidad en la cabecera X-Problemas-Planilla.
 */
function avisoProblemas(problemas, cantidad) {
  const lista = Array.isArray(problemas)
    ? problemas.filter(p => p && typeof p.mensaje === 'string' && p.mensaje.trim())
    : [];
  const n = lista.length || Number(cantidad) || 0;
  if (n <= 0) return null;

  const caja = document.createElement('div');
  caja.className = 'aviso warning resultado-aviso';
  caja.setAttribute('role', 'note');
  const cuerpo = document.createElement('div');
  const titulo = document.createElement('strong');
  titulo.textContent = n === 1 ? 'Un aviso sobre la planilla completa' : `${n} avisos sobre la planilla completa`;
  cuerpo.appendChild(titulo);

  if (lista.length) {
    for (const p of lista) {
      const linea = document.createElement('p');
      linea.textContent = p.mensaje.trim(); // texto del servidor, siempre como texto
      cuerpo.appendChild(linea);
    }
  } else {
    const linea = document.createElement('p');
    linea.textContent = 'Por ejemplo, el documento no indica el período, y sin él no se puede verificar la cuota patronal. No impide la descarga; consulta el detalle en la planilla.';
    cuerpo.appendChild(linea);
  }

  caja.append(UI.nodoIcono('alerta'), cuerpo);
  return caja;
}

function pintarResultado({ tipo, titulo, texto, dato, acciones, avisoExtra }) {
  const caja = $('resultado');
  caja.className = `resultado ${tipo}`;
  caja.replaceChildren();

  const marca = document.createElement('div');
  marca.className = 'resultado-marca';
  if (tipo === 'exito') marca.innerHTML = UI.sello('ok', true); // SVG constante, sin datos externos
  else marca.appendChild(UI.nodoIcono('alerta'));

  const h = document.createElement('h3');
  h.textContent = titulo;
  const p = document.createElement('p');
  p.textContent = texto;
  caja.append(marca, h, p);

  if (dato) {
    const d = document.createElement('span');
    d.className = 'resultado-dato';
    d.textContent = dato;
    caja.appendChild(d);
  }

  for (const aviso of [].concat(avisoExtra || [])) if (aviso) caja.appendChild(aviso);

  const fila = document.createElement('div');
  fila.className = 'resultado-acciones';
  fila.append(...acciones);
  caja.appendChild(fila);

  marcarPaso('resultado');
  mostrarVista('resultado');
  caja.classList.add('escala');
  caja.focus();
}

function botonOtraCarga() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ghost';
  b.textContent = 'Cargar otra planilla';
  b.addEventListener('click', () => {
    mostrarVista('formulario');
    $('file').focus();
  });
  return b;
}

function irARevision(id, nombre) {
  try { sessionStorage.setItem(`valia:titulo:${id}`, nombre || ''); } catch { /* sin almacenamiento */ }
  location.href = `revision.html?id=${encodeURIComponent(id)}`;
}

// ============================================================
// ENVÍO
// ============================================================

$('upload-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!selected || busy) return;

  busy = true;
  $('controls').disabled = true;
  status('');
  etapaSubida();

  const archivo = selected;
  const previa = previaDetectada; // clearSelection() la limpia al terminar

  try {
    const xhr = await enviar(archivo);
    detenerRotacion();

    if (xhr.status === 401) { window.ValiaAuth.sesionExpirada(); return; }
    if (xhr.status === 403) {
      const datos403 = await leerJSON(xhr);
      if (datos403 && datos403.codigo === 'CSRF_INVALIDO') {
        await window.ValiaApi.renovarToken();
        throw new Error('La protección de tu sesión se renovó. Envía la planilla de nuevo.');
      }
      window.ValiaAuth.avisoSinPermiso(window.ValiaApi.mensajeDe(datos403, undefined));
    }

    // ---------------------------------------------
    // PLANILLA CON ERRORES → revisión
    // ---------------------------------------------
    if (xhr.status === 422) {
      const data = await leerJSON(xhr);

      if (data && data.requiereRevision && data.id) {
        const e = Number(data.totalErrores || 0);
        const a = Number(data.totalAnomalias || 0);
        const partes = [];
        if (e > 0) partes.push(`${e} ${e === 1 ? 'error de datos' : 'errores de datos'}`);
        if (a > 0) partes.push(`${a} ${a === 1 ? 'anomalía de cálculo CSS' : 'anomalías de cálculo CSS'}`);

        const ir = document.createElement('button');
        ir.type = 'button';
        ir.className = 'primary';
        ir.textContent = 'Ir a la revisión';
        ir.addEventListener('click', () => irARevision(data.id, archivo.name));

        // El servidor informa `reemplazoDe` (id o null). Solo si el campo no viene se consulta la bitácora.
        const informado = Object.prototype.hasOwnProperty.call(data, 'reemplazoDe');
        const reemplazo = informado ? !!data.reemplazoDe : await confirmarReemplazo(data.id);
        const avisoExtra = [
          reemplazo ? avisoReemplazo(archivo.name, previa && (!data.reemplazoDe || previa.id === data.reemplazoDe) ? previa : null) : null,
          avisoProblemas(data.problemasPlanilla)
        ].filter(Boolean);
        pintarResultado({
          tipo: 'revisar',
          titulo: 'Planilla recibida',
          texto: `Encontramos ${partes.join(' y ') || 'puntos por revisar'}. Te llevamos al panel de revisión…`,
          dato: archivo.name,
          acciones: [ir],
          avisoExtra
        });
        clearSelection();

        // Con avisos de planilla se da más tiempo para leerlos (la revisión también los muestra).
        setTimeout(() => irARevision(data.id, archivo.name), avisoExtra.length ? 4500 + (avisoExtra.length - 1) * 2000 : 1800);
        return;
      }

      // 422 por otra razón (formato no reconocido, no es planilla, etc.)
      throw new Error(window.ValiaMensajes.mensajeSeguro(422, data));
    }

    if (xhr.status < 200 || xhr.status >= 300) {
      const data = await leerJSON(xhr);
      // Nunca se muestra el código HTTP ni detalles internos al empleador.
      throw new Error(window.ValiaMensajes.mensajeSeguro(xhr.status, data));
    }

    // ---------------------------------------------
    // PLANILLA OK → descarga inmediata
    // ---------------------------------------------
    const disposition = xhr.getResponseHeader('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : 'resultado.xlsx';
    descargarBlob(xhr.response, filename);

    const planillaId = xhr.getResponseHeader('X-Planilla-Id') || '';
    // Cabecera X-Planilla-Reemplazada (solo si el reemplazo se hizo). Sin ella no hay forma de distinguir
    // «no hubo» de «backend anterior»: solo si el aviso previo anticipó una planilla se consulta la bitácora.
    const idReemplazada = xhr.getResponseHeader('X-Planilla-Reemplazada');
    const reemplazo = idReemplazada ? true : (previa ? await confirmarReemplazo(planillaId) : false);
    const acciones = [];
    if (planillaId) acciones.push(enlace('Ver la planilla', `revision.html?id=${encodeURIComponent(planillaId)}`, 'primary'));
    else acciones.push(enlace('Ir a mis planillas', 'dashboard.html', 'primary'));
    acciones.push(botonOtraCarga());

    pintarResultado({
      tipo: 'exito',
      titulo: 'Planilla validada sin errores',
      texto: `Descarga iniciada. Quedó registrada en «Mis planillas»${planillaId ? ` (ID ${planillaId.slice(0, 8)}…)` : ''}.`,
      dato: filename,
      acciones,
      avisoExtra: [
        reemplazo ? avisoReemplazo(archivo.name, previa && (!idReemplazada || previa.id === idReemplazada) ? previa : null) : null,
        avisoProblemas(null, xhr.getResponseHeader('X-Problemas-Planilla'))
      ]
    });

    clearSelection();

  } catch (error) {
    detenerRotacion();
    mostrarVista('formulario');
    status(
      error.name === 'AbortError'
        ? 'VALIA tardó demasiado en responder. Antes de reenviar, revisa «Mis planillas» para confirmar si la carga se registró.'
        : error instanceof TypeError
          ? 'No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.'
          : error.message,
      'error'
    );
    $('status').focus();
  } finally {
    busy = false;
    $('controls').disabled = false;
    $('submit').disabled = !selected;
  }
});
