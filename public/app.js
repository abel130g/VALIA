// Servir public/ desde la misma API permite usar una URL relativa sin CORS.
const ENDPOINT = '/api/planillas';
const MAX_BYTES = 15 * 1024 * 1024;
const $ = id => document.getElementById(id);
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
  $('file-name').textContent = file.name;
  $('file-size').textContent = `${(file.size / 1024).toLocaleString('es', { maximumFractionDigits: 1 })} KB · Listo para enviar`;
  $('selection').hidden = false;
  $('submit').disabled = false;
}

$('file').addEventListener('change', event => choose(Array.from(event.target.files)));
$('remove').addEventListener('click', () => { clearSelection(); status(''); $('file').focus(); });

for (const name of ['dragenter', 'dragover']) $('dropzone').addEventListener(name, event => { event.preventDefault(); if (!busy) $('dropzone').classList.add('drag'); });
for (const name of ['dragleave', 'drop']) $('dropzone').addEventListener(name, event => { event.preventDefault(); $('dropzone').classList.remove('drag'); });
$('dropzone').addEventListener('drop', event => choose(Array.from(event.dataTransfer.files)));

$('upload-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!selected || busy) return;

  busy = true;
  $('controls').disabled = true;
  $('submit').textContent = 'Enviando…';
  status('Enviando archivo. Espera la confirmación de recepción.');

  const body = new FormData();
  body.append('archivo', selected);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);

  try {
    const response = await fetch(ENDPOINT, { method: 'POST', body, signal: controller.signal });

    // ---------------------------------------------
    // PLANILLA CON ERRORES → redirigir a revisión
    // ---------------------------------------------
    if (response.status === 422) {
      const data = await response.json().catch(() => null);

      if (data && data.requiereRevision && data.id) {
        const e = Number(data.totalErrores || 0);
        const a = Number(data.totalAnomalias || 0);
        const partes = [];
        if (e > 0) partes.push(`${e} ${e === 1 ? 'error de datos' : 'errores de datos'}`);
        if (a > 0) partes.push(`${a} ${a === 1 ? 'anomalía de cálculo CSS' : 'anomalías de cálculo CSS'}`);
        status(
          `Planilla recibida. Encontramos ${partes.join(' y ') || 'puntos por revisar'}. Te llevamos al panel de revisión…`,
          'warning'
        );

        setTimeout(() => {
          location.href = `revision.html?id=${encodeURIComponent(data.id)}`;
        }, 1500);

        return;
      }

      // 422 por otra razón (formato no reconocido, no es planilla, etc.)
      throw new Error(window.ValiaMensajes.mensajeSeguro(422, data));
    }

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      // Nunca se muestra el código HTTP ni detalles internos al empleador.
      throw new Error(window.ValiaMensajes.mensajeSeguro(response.status, data));
    }

    // ---------------------------------------------
    // PLANILLA OK → descarga inmediata
    // ---------------------------------------------
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : 'resultado.xlsx';

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    const planillaId = response.headers.get('X-Planilla-Id') || '';
    status(
      `Planilla validada sin errores. Descarga iniciada: ${filename}. Quedó registrada en «Mis planillas»${planillaId ? ` (ID ${planillaId.slice(0, 8)}…)` : ''}.`,
      'success'
    );

    clearSelection();

  } catch (error) {
    status(
      error.name === 'AbortError'
        ? 'VALIA tardó demasiado en responder. Antes de reenviar, revisa «Mis planillas» para confirmar si la carga se registró.'
        : error instanceof TypeError
          ? 'No pudimos conectar con VALIA. Comprueba tu conexión e inténtalo de nuevo.'
          : error.message,
      'error'
    );
  } finally {
    clearTimeout(timer);
    busy = false;
    $('controls').disabled = false;
    $('submit').disabled = !selected;
    $('submit').textContent = 'Enviar planilla ↗';
    $('status').focus();
  }
});