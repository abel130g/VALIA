// Servir public/ desde la misma API permite usar una URL relativa sin CORS.
const ENDPOINT = '/api/planillas';
const MAX_BYTES = 5 * 1024 * 1024;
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
  if (file.size > MAX_BYTES) return status('El archivo supera el máximo de 5 MB. Selecciona uno más pequeño.', 'error');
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
  const timer = setTimeout(() => controller.abort(), 60000);
 try {
    const response = await fetch(ENDPOINT, { method: 'POST', body, signal: controller.signal });
    
    // Si el servidor responde con un error (ej. 400 o 500), intentamos leer el JSON de error
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.mensaje || (response.status === 413 ? 'El archivo supera el tamaño permitido por el servidor.' : `El servidor rechazó la carga (HTTP ${response.status}). Revisa el formato y el tamaño del archivo.`));
    }

    // Como el servidor respondió OK, recibimos el Excel binario (Blob)
    const blob = await response.blob();
    const urlBlob = window.URL.createObjectURL(blob);

    // Creamos un enlace temporal para forzar la descarga en el navegador
    const linkTemporal = document.createElement('a');
    linkTemporal.href = urlBlob;
    linkTemporal.download = `Reporte_Auditoria_${selected.name.replace(/\.[^/.]+$/, '')}.xlsx`;
    document.body.appendChild(linkTemporal);
    linkTemporal.click();
    
    // Limpieza de memoria
    document.body.removeChild(linkTemporal);
    window.URL.revokeObjectURL(urlBlob);

    status('¡Planilla procesada con éxito! El reporte Excel se ha descargado.', 'success');
    clearSelection();
  } catch (error) {
    status(error.name === 'AbortError' ? 'La API no respondió a tiempo. No pudimos procesar el archivo; comprueba el servidor antes de reenviar.' : error instanceof TypeError ? 'No pudimos conectar con el servidor. Comprueba que la API esté en ejecución.' : error.message, 'error');
  }
});
