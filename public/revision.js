const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const planillaId = params.get('id');

let planilla = null;
let editorActivo = false;
let modoEdicion = false;

const TIPOS_DOCUMENTO = [
  'Cédula',
  'Cédula de Extranjero (E)',
  'Naturalizado (N)',
  'Panameño en el Extranjero (PE)',
  'Pasaporte'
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

// ============================================================
// UTILIDADES
// ============================================================

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/**
 * Reemplaza la planilla en memoria con la respuesta del backend.
 * Si esa respuesta no incluye `integridad` (p. ej. PATCH o "marcar corregida"),
 * se conserva el último resultado conocido en vez de borrar el indicador.
 */
function actualizarPlanilla(nueva) {
  const previa = planilla?.integridad;
  planilla = nueva;
  if (planilla && planilla.integridad === undefined && previa !== undefined) {
    planilla.integridad = previa;
  }
}

function erroresDeEmpleado(indice) {
  const fila = planilla.filas[indice];
  return planilla.errores.filter(e => e.fila === fila);
}

function errorEnCampo(indice, campo) {
  return erroresDeEmpleado(indice).find(e => e.campo === campo);
}

function valorLegible(valor, tipo) {
  if (valor === null || valor === undefined) {
    return tipo === 'number' ? '0' : '';
  }
  return String(valor);
}

// ============================================================
// RENDERIZADO
// ============================================================

function renderizarMeta() {
  $('rev-titulo').textContent = planilla.nombreArchivo;

  $('rev-meta').innerHTML = `
    <span class="chip">${escapeHtml(planilla.nombreEmpresa)}</span>
    <span class="chip">${escapeHtml(planilla.periodo)}</span>
    <span class="chip">${planilla.totalEmpleados} empleados</span>
    ${
      planilla.totalErrores > 0
        ? `<span class="chip warning">${planilla.totalErrores} ${planilla.totalErrores === 1 ? 'error pendiente' : 'errores pendientes'}</span>`
        : `<span class="chip success">Sin errores</span>`
    }
  `;
}

function renderizarIntegridad() {
  const el = $('integridad');
  const html = window.ValiaIntegridad ? window.ValiaIntegridad.htmlTarjeta(planilla.integridad) : '';
  if (!html) {
    el.hidden = true;
    el.innerHTML = '';
    el.className = 'integridad-card';
    el.removeAttribute('role');
    return;
  }
  el.className = `integridad-card ${window.ValiaIntegridad.claseTarjeta(planilla.integridad)}`;
  el.setAttribute('role', window.ValiaIntegridad.rolTarjeta(planilla.integridad));
  el.innerHTML = html;
  el.hidden = false;
}

function renderizarResumen() {
  const resumenEl = $('resumen');
  const cantidad = planilla.totalErrores;
  const empleadosConErrores = planilla.empleados.filter((_, i) => erroresDeEmpleado(i).length > 0).length;
  resumenEl.hidden = false;
  resumenEl.className = cantidad > 0 ? 'warning' : 'success';

  const titulo = document.createElement('strong');
  const detalle = document.createElement('span');
  if (cantidad > 0) {
    titulo.textContent = `${cantidad} ${cantidad === 1 ? 'error pendiente' : 'errores pendientes'} en ${empleadosConErrores} ${empleadosConErrores === 1 ? 'empleado' : 'empleados'}`;
    detalle.textContent = modoEdicion
      ? 'Selecciona la celda resaltada para corregirla. Los cambios se guardan por celda.'
      : `Selecciona «Editar planilla» para ${cantidad === 1 ? 'corregirlo' : 'corregirlos'}.`;
  } else {
    titulo.textContent = modoEdicion ? 'Modo edición activo' : 'Planilla sin errores';
    detalle.textContent = modoEdicion
      ? 'Selecciona cualquier celda para cambiarla. Los cambios se guardan por celda.'
      : 'Puedes revisar los datos o descargar el Excel SIPE.';
  }

  const copia = document.createElement('div');
  copia.className = 'resumen-copy';
  copia.append(titulo, detalle);
  resumenEl.replaceChildren(copia);
}

function renderizarBotones() {
  $('btn-modo').disabled = editorActivo || !planilla;
  $('btn-modo').textContent = modoEdicion ? 'Terminar edición' : 'Editar planilla';
  $('btn-modo').setAttribute('aria-pressed', String(modoEdicion));
  $('modo-titulo').textContent = modoEdicion ? 'EDITANDO PLANILLA' : 'CONSULTA DE PLANILLA';
  $('btn-marcar').disabled = !modoEdicion || editorActivo || planilla.totalErrores > 0;
  const alterada = window.ValiaIntegridad?.esAlterada(planilla.integridad) ?? false;
  $('btn-descargar').disabled =
    editorActivo || planilla.totalErrores > 0 || planilla.estado === 'pendiente' || alterada;
  $('btn-descargar').title = alterada
    ? 'No disponible: se detectó una alteración en el archivo original.'
    : '';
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

    const erroresEmp = erroresDeEmpleado(i);

    const tdNum = document.createElement('td');
    tdNum.textContent = planilla.filas[i] ?? i + 1;
    if (erroresEmp.length > 0) tdNum.classList.add('fila-error');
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

/**
 * Pinta una celda en modo "solo lectura".
 * Solo agrega interacción cuando la persona activó el modo edición.
 */
function pintarCelda(td, indice, col) {
  const emp = planilla.empleados[indice];
  const valor = emp[col.campo];
  const err = errorEnCampo(indice, col.campo);

  td.innerHTML = '';
  td.className = '';
  td.removeAttribute('title');
  td.onclick = null;

  td.textContent = valor === null || valor === undefined ? '—' : String(valor);
  td.style.cursor = modoEdicion ? 'pointer' : 'default';
  td.removeAttribute('tabindex');
  if (modoEdicion) {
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
  if (modoEdicion) {
    td.onclick = () => abrirEditor(td, indice, col);
    td.onkeydown = e => {
      if (e.target === td && e.key === 'Enter') { e.preventDefault(); abrirEditor(td, indice, col); }
    };
  }
}
// ============================================================
// EDITOR INLINE
// ============================================================

function abrirEditor(td, indice, col) {
  if (!modoEdicion || editorActivo || td.querySelector('input, select')) return;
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
      opt.value = op;
      opt.textContent = op;
      if (op === valorActual) opt.selected = true;
      control.appendChild(opt);
    }
  } else {
    control = document.createElement('input');
    control.type = 'text';
    if (col.tipo === 'number') control.inputMode = 'decimal';
    if (col.tipo === 'number') control.step = '0.01';
    if (col.placeholder) control.placeholder = col.placeholder;
    control.value =
      valorActual === null || valorActual === undefined ? '' : valorActual;
    control.className = 'celda-input';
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

    const actualStr =
      valorActual === null || valorActual === undefined
        ? ''
        : String(valorActual);

    if (String(nuevoValor) === actualStr) {
      guardando = true;
      editorActivo = false;
      renderizarBotones();
      pintarCelda(td, indice, col);
      return;
    }

    guardando = true;

    try {
      const res = await fetch(
        `/api/planillas/${encodeURIComponent(planillaId)}/empleados/${indice}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campo: col.campo, valor: nuevoValor })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.mensaje || 'Error al actualizar');

      actualizarPlanilla(data.planilla);

      renderizarTablaCompleta();

      renderizarMeta();
      renderizarIntegridad();
      renderizarResumen();
      renderizarBotones();

      // ⚠️ NO reabrir automáticamente — el usuario decide si hace clic
    } catch (err) {
      alert('No se pudo guardar: ' + err.message);
      pintarCelda(td, indice, col);
    } finally {
      editorActivo = false;
      renderizarBotones();
    }
  };

  control.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      guardar();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelar();
    }
  });

  control.addEventListener('blur', () => {
    setTimeout(() => {
      if (guardando) return;
      if (td.contains(control)) guardar();
    }, 120);
  });
}

// ============================================================
// BOTONES SUPERIORES
// ============================================================

$('btn-modo').addEventListener('click', () => {
  if (editorActivo || !planilla) return;
  modoEdicion = !modoEdicion;
  renderizarResumen();
  renderizarBotones();
  renderizarTablaCompleta();
});

$('btn-marcar').addEventListener('click', async () => {
  try {
    const res = await fetch(
      `/api/planillas/${encodeURIComponent(planillaId)}/marcar-corregida`,
      { method: 'POST' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.mensaje || 'No se pudo marcar');

    actualizarPlanilla(data.planilla);
    renderizarTodo();
    alert('Planilla marcada como corregida. Ya puedes descargarla.');
  } catch (err) {
    alert(err.message);
  }
});

$('btn-descargar').addEventListener('click', () => {
  window.location.href = `/api/planillas/${encodeURIComponent(planillaId)}/descargar`;
});

// ============================================================
// RENDER COMPLETO
// ============================================================

function renderizarTodo() {
  renderizarMeta();
  renderizarIntegridad();
  renderizarResumen();
  renderizarBotones();
  renderizarTablaCompleta();
}

// ============================================================
// CARGA INICIAL
// ============================================================

async function cargar() {
  if (!planillaId) {
    $('loading').hidden = true;
    $('error').hidden = false;
    $('error').textContent = 'Falta el ID de la planilla.';
    return;
  }

  try {
    const res = await fetch(`/api/planillas/${encodeURIComponent(planillaId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.mensaje || 'Planilla no encontrada');

    planilla = data.planilla;
    $('loading').hidden = true;
    $('content').hidden = false;
    renderizarTodo();
  } catch (err) {
    $('loading').hidden = true;
    $('error').hidden = false;
    $('error').textContent = 'No se pudo cargar la planilla: ' + err.message;
  }
}

cargar();