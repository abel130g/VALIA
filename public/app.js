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

  if (avisoExtra) caja.appendChild(avisoExtra);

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

  try {
    const xhr = await enviar(archivo);
    detenerRotacion();

    if (xhr.status === 401) { window.ValiaAuth.sesionExpirada(); return; }
    if (xhr.status === 403) window.ValiaAuth.avisoSinPermiso();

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

        const avisoExtra = avisoProblemas(data.problemasPlanilla);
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
        setTimeout(() => irARevision(data.id, archivo.name), avisoExtra ? 4500 : 1800);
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
      avisoExtra: avisoProblemas(null, xhr.getResponseHeader('X-Problemas-Planilla'))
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
