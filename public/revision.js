const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const planillaId = params.get('id');

let planilla = null;
let eventos = [];
let trazaExpandida = false;
let editorActivo = false;
let modoEdicion = false;

const Mensajes = window.ValiaMensajes;
const Traza = window.ValiaTrazabilidad;

const TIPOS_DOCUMENTO = [
  'Cédula', 'Cédula de Extranjero (E)', 'Naturalizado (N)', 'Panameño en el Extranjero (PE)', 'Pasaporte'
];

const COLUMNAS = [
  { campo: 'tipoDocumento', etiqueta: 'Tipo Doc.', tipo: 'select', opciones: TIPOS_DOCUMENTO },
  { campo: 'numeroDocumento', etiqueta: 'Núm. Doc.', tipo: 'text', placeholder: '8-123-4567' },
  { campo: 'numeroSeguroSocial', etiqueta: 'NSS', tipo: 'text', placeholder: '8 a 10 dígitos sin guiones' },
  { campo: 'nombre', etiqueta: 'Nombre', tipo: 'text' },
  { campo: 'apellido', etiqueta: 'Apellido', tipo: 'text' },
  { campo: 'sueldo', etiqueta: 'Sueldo', tipo: 'number' },
  { campo: 'horasExtras', etiqueta: 'H. Extras', tipo: 'number' },
  { campo: 'impuestoSobreRenta', etiqueta: 'ISR', tipo: 'number' },
  { campo: 'decimoTercerMes', etiqueta: '13° Mes', tipo: 'number' },
  { campo: 'vacaciones', etiqueta: 'Vacaciones', tipo: 'number' },
  { campo: 'comisiones', etiqueta: 'Comisiones', tipo: 'number' },
  { campo: 'bonificaciones', etiqueta: 'Bonificaciones', tipo: 'number' },
  { campo: 'combustible', etiqueta: 'Combustible', tipo: 'number' },
  { campo: 'dieta', etiqueta: 'Dieta', tipo: 'number' },
  { campo: 'salarioEnEspecie', etiqueta: 'Sal. Especie', tipo: 'number' },
  { campo: 'viaticos', etiqueta: 'Viáticos', tipo: 'number' },
  { campo: 'gastoRepresentacion', etiqueta: 'Gasto Rep.', tipo: 'number' },
  { campo: 'impuestoSobreRentaGastoRepresentacion', etiqueta: 'ISR Gto.Rep.', tipo: 'number' },
  { campo: 'decimoTercerMesGastoRepresentacion', etiqueta: '13° Gto.Rep.', tipo: 'number' },
  { campo: 'primasProduccion', etiqueta: 'Primas Prod.', tipo: 'number' },
  { campo: 'dividendo', etiqueta: 'Dividendo', tipo: 'number' },
  { campo: 'participacionBeneficioIngresos', etiqueta: 'Part. Benef.', tipo: 'number' },
  { campo: 'gratificacionAguinaldo', etiqueta: 'Aguinaldo', tipo: 'number' },
  { campo: 'preaviso', etiqueta: 'Preaviso', tipo: 'number' },
  { campo: 'indemnizacion', etiqueta: 'Indemnización', tipo: 'number' }
];

const ESTADOS = {
  pendiente: { texto: 'Pendiente de corrección', clase: 'warning' },
  corregida: { texto: 'Corregida · lista para descargar', clase: 'info' },
  completada: { texto: 'Completada · solo lectura', clase: 'success' },
  rechazada: { texto: 'Rechazada', clase: 'error' }
};

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function plural(n, uno, varios) { return `${n} ${n === 1 ? uno : varios}`; }

// ============================================================
// AVISOS (reemplazan los alert() del navegador)
// ============================================================

let avisoTimer = null;
function aviso(mensaje, tipo = 'error') {
  const el = $('aviso');
  clearTimeout(avisoTimer);
  if (!mensaje) { el.hidden = true; el.textContent = ''; return; }
  el.className = `aviso ${tipo}`;
  el.replaceChildren();
  const texto = document.createElement('span');
  texto.textContent = mensaje; // textContent: nunca se interpreta HTML del servidor
  const cerrar = document.createElement('button');
  cerrar.type = 'button';
  cerrar.className = 'aviso-cerrar';
  cerrar.setAttribute('aria-label', 'Cerrar aviso');
  cerrar.textContent = '×';
  cerrar.onclick = () => aviso('');
  el.append(texto, cerrar);
  el.hidden = false;
  if (tipo === 'success') avisoTimer = setTimeout(() => aviso(''), 6000);
}

// ============================================================
// ESTADO DERIVADO
// ============================================================

function actualizarPlanilla(nueva) {
  const previa = planilla?.integridad;
  planilla = nueva;
  if (planilla && planilla.integridad === undefined && previa !== undefined) {
    planilla.integridad = previa;
  }
}

function totalErrores() { return Number(planilla.totalErrores || 0); }
function totalAnomalias() { return Number(planilla.totalAnomalias || 0); }
function totalProblemas() { return totalErrores() + totalAnomalias(); }
function estaAlterada() {
  return !!(window.ValiaIntegridad && window.ValiaIntegridad.esAlterada(planilla.integridad));
}

function erroresDeEmpleado(indice) {
  const fila = planilla.filas[indice];
  return planilla.errores.filter(e => e.fila === fila);
}

function errorEnCampo(indice, campo) {
  return erroresDeEmpleado(indice).find(e => e.campo === campo);
}

function anomaliasCSS() {
  return (Array.isArray(planilla.verificacionCSS) ? planilla.verificacionCSS : [])
    .filter(v => v && v.estado === 'Anomalía');
}

function anomaliaDeFila(fila) {
  return anomaliasCSS().find(v => v.fila === fila);
}

// ============================================================
// RENDER
// ============================================================

function renderizarMeta() {
  $('rev-titulo').textContent = planilla.nombreArchivo;
  const est = ESTADOS[planilla.estado] || { texto: planilla.estado || 'Sin estado', clase: '' };
  const e = totalErrores();
  const a = totalAnomalias();
  $('rev-meta').innerHTML = `
    <span class="chip estado ${est.clase}">${escapeHtml(est.texto)}</span>
    <span class="chip">${escapeHtml(planilla.nombreEmpresa)}</span>
    <span class="chip">${escapeHtml(planilla.periodo)}</span>
    <span class="chip">${plural(Number(planilla.totalEmpleados || 0), 'empleado', 'empleados')}</span>
    ${e > 0 ? `<span class="chip warning">${plural(e, 'error de datos', 'errores de datos')}</span>` : ''}
    ${a > 0 ? `<span class="chip warning">${plural(a, 'anomalía CSS', 'anomalías CSS')}</span>` : ''}
    ${e === 0 && a === 0 ? `<span class="chip success">Sin errores ni anomalías</span>` : ''}
  `;
}

function renderizarIntegridad() {
  const el = $('integridad');
  const html = window.ValiaIntegridad ? window.ValiaIntegridad.htmlTarjeta(planilla.integridad) : '';
  if (!html) {
    el.hidden = true; el.innerHTML = ''; el.className = 'integridad-card'; el.removeAttribute('role'); return;
  }
  el.className = `integridad-card ${window.ValiaIntegridad.claseTarjeta(planilla.integridad)}`;
  el.setAttribute('role', window.ValiaIntegridad.rolTarjeta(planilla.integridad));
  el.innerHTML = html;
  el.hidden = false;
}

function renderizarResumen() {
  const resumenEl = $('resumen');
  const e = totalErrores();
  const a = totalAnomalias();
  const esCompletada = planilla.estado === 'completada';
  const empleadosConErrores = planilla.empleados.filter((_, i) => erroresDeEmpleado(i).length > 0).length;

  resumenEl.hidden = false;
  const titulo = document.createElement('strong');
  const detalle = document.createElement('span');

  if (estaAlterada()) {
    resumenEl.className = 'error';
    titulo.textContent = 'Acciones bloqueadas por seguridad';
    detalle.textContent = 'El archivo original no coincide con su huella digital. No se puede editar ni descargar; vuelve a cargar el archivo original.';
  } else if (e > 0 || a > 0) {
    resumenEl.className = 'warning';
    const partes = [];
    if (e > 0) partes.push(`${plural(e, 'error de datos', 'errores de datos')} en ${plural(empleadosConErrores, 'empleado', 'empleados')}`);
    if (a > 0) partes.push(plural(a, 'anomalía de cálculo CSS', 'anomalías de cálculo CSS'));
    titulo.textContent = partes.join(' y ');
    detalle.textContent = modoEdicion
      ? 'Selecciona la celda resaltada para corregirla. Cada cambio se guarda y revalida al instante.'
      : 'Selecciona «Editar planilla» para corregir. Hasta resolverlo no se puede generar el Excel SIPE.';
  } else if (esCompletada) {
    resumenEl.className = 'success';
    titulo.textContent = 'Planilla completada (solo lectura)';
    detalle.textContent = 'El Excel SIPE ya fue generado. Puedes volver a descargarlo; los datos ya no se pueden modificar.';
  } else {
    resumenEl.className = 'success';
    titulo.textContent = 'Planilla sin errores · lista para descargar';
    detalle.textContent = modoEdicion
      ? 'Selecciona cualquier celda para cambiarla. Los cambios se guardan por celda.'
      : 'Descarga el Excel SIPE. Al hacerlo la planilla queda completada y en solo lectura.';
  }

  const copia = document.createElement('div');
  copia.className = 'resumen-copy';
  copia.append(titulo, detalle);
  resumenEl.replaceChildren(copia);
}

function renderizarAnomalias() {
  const ul = $('anomalias');
  const lista = anomaliasCSS();
  if (lista.length === 0) { ul.hidden = true; ul.replaceChildren(); return; }
  const MAX = 5;
  ul.replaceChildren();
  for (const v of lista.slice(0, MAX)) {
    const li = document.createElement('li');
    const fila = document.createElement('strong');
    fila.textContent = `Fila ${v.fila}`;
    const txt = document.createElement('span');
    txt.textContent = (Array.isArray(v.mensajes) && v.mensajes.length)
      ? v.mensajes.join(' ')
      : 'La cuota declarada no coincide con el cálculo esperado.';
    li.append(fila, txt);
    ul.appendChild(li);
  }
  if (lista.length > MAX) {
    const li = document.createElement('li');
    li.className = 'mas';
    li.textContent = `y ${lista.length - MAX} más (marcadas con ⚠ en la columna «Fila / registro»).`;
    ul.appendChild(li);
  }
  ul.hidden = false;
}

function mostrar(btn, visible) { btn.style.display = visible ? 'inline-block' : 'none'; }

function renderizarBotones() {
  const esCompletada = planilla.estado === 'completada';
  const hayProblemas = totalProblemas() > 0;
  const alterada = estaAlterada();
  const btnModo = $('btn-modo');
  const btnMarcar = $('btn-marcar');
  const btnDescargar = $('btn-descargar');

  if (alterada) {
    modoEdicion = false;
    mostrar(btnModo, false); mostrar(btnMarcar, false); mostrar(btnDescargar, false);
    $('modo-titulo').textContent = 'PLANILLA BLOQUEADA';
    return;
  }

  if (esCompletada) {
    mostrar(btnModo, false); mostrar(btnMarcar, false); mostrar(btnDescargar, true);
    btnDescargar.disabled = false;
    btnDescargar.textContent = 'Descargar de nuevo';
    $('modo-titulo').textContent = 'CONSULTA DE PLANILLA (SOLO LECTURA)';
    return;
  }

  btnDescargar.textContent = 'Descargar Excel SIPE';

  if (modoEdicion) {
    mostrar(btnModo, true);
    btnModo.textContent = 'Terminar edición';
    btnModo.disabled = editorActivo;
    mostrar(btnMarcar, true);
    btnMarcar.disabled = hayProblemas || editorActivo;
    btnMarcar.title = hayProblemas ? 'Corrige los errores y anomalías pendientes para habilitarlo' : '';
    mostrar(btnDescargar, false);
    $('modo-titulo').textContent = 'EDITANDO PLANILLA';
    return;
  }

  mostrar(btnModo, true);
  btnModo.textContent = 'Editar planilla';
  btnModo.disabled = editorActivo || !planilla;
  mostrar(btnMarcar, false);
  mostrar(btnDescargar, !hayProblemas);
  btnDescargar.disabled = hayProblemas;
  $('modo-titulo').textContent = 'CONSULTA DE PLANILLA';
}

function renderizarTablaCompleta() {
  const tabla = $('tabla');
  tabla.innerHTML = '';
  const thead = document.createElement('thead');
  const filaHead = document.createElement('tr');
  const thNum = document.createElement('th');
  thNum.textContent = 'Fila / registro';
  filaHead.appendChild(thNum);

  for (const col of COLUMNAS) {
    const th = document.createElement('th');
    th.textContent = col.etiqueta;
    filaHead.appendChild(th);
  }
  thead.appendChild(filaHead);
  tabla.appendChild(thead);

  const tbody = document.createElement('tbody');
  planilla.empleados.forEach((emp, i) => {
    const tr = document.createElement('tr');
    tr.dataset.indice = String(i);
    const fila = planilla.filas[i] ?? i + 1;
    const erroresEmp = erroresDeEmpleado(i);
    const anomalia = anomaliaDeFila(fila);
    const tdNum = document.createElement('td');
    tdNum.textContent = fila;
    if (erroresEmp.length > 0) tdNum.classList.add('fila-error');
    if (anomalia) {
      tdNum.classList.add('fila-anomalia');
      tdNum.title = (anomalia.mensajes || []).join(' ') || 'Anomalía de cálculo CSS';
      const marca = document.createElement('span');
      marca.className = 'marca-anomalia';
      marca.textContent = ' ⚠';
      marca.setAttribute('aria-label', 'Anomalía de cálculo CSS');
      tdNum.appendChild(marca);
    }
    tr.appendChild(tdNum);

    for (const col of COLUMNAS) {
      const td = document.createElement('td');
      td.dataset.campo = col.campo;
      pintarCelda(td, i, col);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });
  tabla.appendChild(tbody);
}

function pintarCelda(td, indice, col) {
  const emp = planilla.empleados[indice];
  const valor = emp[col.campo];
  const err = errorEnCampo(indice, col.campo);
  const esCompletada = planilla.estado === 'completada';

  td.innerHTML = '';
  td.className = '';
  td.removeAttribute('title');
  td.onclick = null;

  td.textContent = valor === null || valor === undefined ? '—' : String(valor);

  const puedeEditar = modoEdicion && !esCompletada && !estaAlterada();

  td.style.cursor = puedeEditar ? 'pointer' : 'default';
  td.removeAttribute('tabindex');

  if (puedeEditar) {
    td.tabIndex = 0;
    td.title = 'Clic o Enter para editar';
  }

  if (err) {
    td.classList.add('celda-error');
    td.title = err.mensaje;
    const detalle = document.createElement('small');
    detalle.textContent = err.mensaje;
    detalle.style.display = 'block';
    td.appendChild(detalle);
  }

  td.onkeydown = null;
  if (puedeEditar) {
    td.onclick = () => abrirEditor(td, indice, col);
    td.onkeydown = e => {
      if (e.target === td && e.key === 'Enter') { e.preventDefault(); abrirEditor(td, indice, col); }
    };
  }
}

function renderizarTrazabilidad() {
  const el = $('trazabilidad');
  if (!Traza) { el.hidden = true; return; }
  el.innerHTML = Traza.htmlPanel(eventos, { expandido: trazaExpandida });
  el.hidden = false;
}

function renderizarTodo() {
  renderizarMeta();
  renderizarIntegridad();
  renderizarResumen();
  renderizarAnomalias();
  renderizarBotones();
  renderizarTablaCompleta();
}

// ============================================================
// DATOS
// ============================================================

async function pedirJSON(url, opciones) {
  const res = await fetch(url, opciones);
  if (!res.ok) throw await Mensajes.errorDeRespuesta(res);
  return res.json();
}

async function recargarPlanilla() {
  const data = await pedirJSON(`/api/planillas/${encodeURIComponent(planillaId)}`);
  actualizarPlanilla(data.planilla);
}

async function cargarEventos() {
  try {
    const data = await pedirJSON(`/api/planillas/${encodeURIComponent(planillaId)}/eventos`);
    eventos = Array.isArray(data.eventos) ? data.eventos : [];
    renderizarTrazabilidad();
  } catch {
    // La trazabilidad es informativa: si falla no se bloquea la revisión.
    const el = $('trazabilidad');
    el.innerHTML = '<div class="traza-cabecera"><div><h2>Actividad de la planilla</h2><p class="traza-sub">No se pudo cargar la actividad en este momento.</p></div></div>';
    el.hidden = false;
  }
}

/** Ante un 409 de integridad, refresca la planilla para que se vea la alerta y se bloqueen acciones. */
async function manejarError(err) {
  aviso(Mensajes.desdeExcepcion(err), 'error');
  if (err && err.codigo === 'INTEGRIDAD_ALTERADA') {
    try { await recargarPlanilla(); } catch { /* el aviso ya explica el problema */ }
    modoEdicion = false;
    renderizarTodo();
    cargarEventos();
  }
}

// ============================================================
// EDICIÓN DE CELDAS
// ============================================================

function abrirEditor(td, indice, col) {
  if (!modoEdicion || editorActivo || planilla.estado === 'completada' || td.querySelector('input, select')) return;
  editorActivo = true;
  renderizarBotones();

  const emp = planilla.empleados[indice];
  const valorActual = emp[col.campo];

  let control;
  if (col.tipo === 'select') {
    control = document.createElement('select');
    control.className = 'celda-input';
    if (!col.opciones.includes(valorActual)) {
      const actual = document.createElement('option');
      actual.value = valorActual ?? ''; actual.textContent = valorActual || 'Selecciona un tipo';
      actual.selected = true; control.appendChild(actual);
    }
    for (const op of col.opciones) {
      const opt = document.createElement('option');
      opt.value = op; opt.textContent = op;
      if (op === valorActual) opt.selected = true;
      control.appendChild(opt);
    }
  } else {
    control = document.createElement('input');
    control.type = 'text';
    if (col.tipo === 'number') { control.inputMode = 'decimal'; control.step = '0.01'; }
    if (col.placeholder) control.placeholder = col.placeholder;
    control.value = valorActual === null || valorActual === undefined ? '' : valorActual;
    control.className = 'celda-input';
    control.maxLength = 120;
  }

  td.innerHTML = '';
  td.appendChild(control);
  control.focus();
  if (control.select) control.select();

  let guardando = false;

  const cancelar = () => {
    if (guardando) return;
    guardando = true;
    editorActivo = false;
    renderizarBotones();
    pintarCelda(td, indice, col);
  };

  const guardar = async () => {
    if (guardando) return;
    const nuevoValor = control.value;
    const actualStr = valorActual === null || valorActual === undefined ? '' : String(valorActual);

    if (String(nuevoValor) === actualStr) {
      guardando = true; editorActivo = false; renderizarBotones(); pintarCelda(td, indice, col); return;
    }

    guardando = true;
    try {
      const data = await pedirJSON(`/api/planillas/${encodeURIComponent(planillaId)}/empleados/${indice}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campo: col.campo, valor: nuevoValor })
      });
      actualizarPlanilla(data.planilla);
      aviso('');
      renderizarTodo();
      cargarEventos();
    } catch (err) {
      pintarCelda(td, indice, col);
      await manejarError(err);
    } finally {
      editorActivo = false;
      renderizarBotones();
    }
  };

  control.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); guardar(); }
    if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
  });

  control.addEventListener('blur', () => {
    setTimeout(() => {
      if (guardando) return;
      if (td.contains(control)) guardar();
    }, 120);
  });
}

// ============================================================
// ACCIONES
// ============================================================

async function descargarExcel() {
  const nombre = await Mensajes.descargar(
    `/api/planillas/${encodeURIComponent(planillaId)}/descargar`,
    `Extraccion_${planilla.nombreArchivo.replace(/\.[^/.]+$/, '')}.xlsx`
  );
  // El backend marca la planilla como completada al descargar: se refleja de inmediato.
  await recargarPlanilla();
  modoEdicion = false;
  renderizarTodo();
  cargarEventos();
  aviso(`Descarga iniciada: ${nombre}. La planilla quedó completada y en solo lectura.`, 'success');
}

$('btn-modo').addEventListener('click', () => {
  if (editorActivo || !planilla || planilla.estado === 'completada' || estaAlterada()) return;
  modoEdicion = !modoEdicion;
  renderizarResumen();
  renderizarBotones();
  renderizarTablaCompleta();
});

$('btn-marcar').addEventListener('click', async () => {
  const btn = $('btn-marcar');
  btn.disabled = true;
  btn.textContent = 'Validando…';
  try {
    const data = await pedirJSON(`/api/planillas/${encodeURIComponent(planillaId)}/marcar-corregida`, { method: 'POST' });
    actualizarPlanilla(data.planilla);
    await descargarExcel();
  } catch (err) {
    await manejarError(err);
    try { await recargarPlanilla(); renderizarTodo(); cargarEventos(); } catch { /* sin cambios */ }
  } finally {
    btn.textContent = 'Marcar corregida';
    renderizarBotones();
  }
});

$('btn-descargar').addEventListener('click', async () => {
  const btn = $('btn-descargar');
  const texto = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Generando…';
  try {
    await descargarExcel();
  } catch (err) {
    btn.textContent = texto;
    await manejarError(err);
  } finally {
    renderizarBotones();
  }
});

$('trazabilidad').addEventListener('click', e => {
  if (!e.target.closest('[data-traza-toggle]')) return;
  trazaExpandida = !trazaExpandida;
  renderizarTrazabilidad();
  const btn = $('trazabilidad').querySelector('[data-traza-toggle]');
  if (btn) btn.focus();
});

async function cargar() {
  if (!planillaId) {
    $('loading').hidden = true; $('error').hidden = false;
    $('error').textContent = 'Falta el identificador de la planilla. Vuelve al historial y ábrela desde allí.';
    return;
  }
  try {
    await recargarPlanilla();
    $('loading').hidden = true; $('content').hidden = false;
    renderizarTodo();
    cargarEventos();
  } catch (err) {
    $('loading').hidden = true; $('error').hidden = false;
    $('error').textContent = Mensajes.desdeExcepcion(err);
  }
}

cargar();
