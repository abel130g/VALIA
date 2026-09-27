const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const planillaId = params.get('id');

let planilla = null;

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
        ? `<span class="chip warning">${planilla.totalErrores} errores pendientes</span>`
        : `<span class="chip success">Sin errores</span>`
    }
  `;
}

function renderizarResumen() {
  const resumenEl = $('resumen');
  resumenEl.hidden = false;

  if (planilla.totalErrores > 0) {
    const conErrores = planilla.empleados.filter(
      (_, i) => erroresDeEmpleado(i).length > 0
    ).length;
    resumenEl.className = '';
    resumenEl.textContent =
      `${planilla.totalErrores} errores en ${conErrores} empleado${conErrores === 1 ? '' : 's'}. ` +
      `Haz clic en las celdas en rojo para corregir.`;
  } else {
    resumenEl.className = 'success';
    resumenEl.textContent = 'No hay errores pendientes. Puedes descargar el Excel SIPE.';
  }
}

function renderizarBotones() {
  $('btn-marcar').disabled = planilla.totalErrores > 0;
  $('btn-descargar').disabled =
    planilla.totalErrores > 0 || planilla.estado === 'pendiente';
}

function renderizarTablaCompleta() {
  const tabla = $('tabla');
  tabla.innerHTML = '';

  const thead = document.createElement('thead');
  const filaHead = document.createElement('tr');
  const thNum = document.createElement('th');
  thNum.textContent = '#';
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
    tdNum.textContent = i + 1;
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
 * Si tiene error, agrega listener de clic para abrir el editor.
 */
function pintarCelda(td, indice, col) {
  const emp = planilla.empleados[indice];
  const valor = emp[col.campo];
  const err = errorEnCampo(indice, col.campo);

  td.innerHTML = '';
  td.className = '';
  td.removeAttribute('title');
  td.onclick = null;

  if (err) {
    td.classList.add('celda-error');
    td.title = err.mensaje;
    td.addEventListener('click', function abrir() {
      td.removeEventListener('click', abrir);
      abrirEditor(td, indice, col);
    });
  } else {
    td.textContent = valor === null || valor === undefined
      ? (col.tipo === 'number' ? '0' : '')
      : valor;
  }
}
// ============================================================
// EDITOR INLINE
// ============================================================

function abrirEditor(td, indice, col) {
  if (td.querySelector('input, select')) return;

  const emp = planilla.empleados[indice];
  const valorActual = emp[col.campo];

  let control;

  if (col.tipo === 'select') {
    control = document.createElement('select');
    control.className = 'celda-input';
    for (const op of col.opciones) {
      const opt = document.createElement('option');
      opt.value = op;
      opt.textContent = op;
      if (op === valorActual) opt.selected = true;
      control.appendChild(opt);
    }
  } else {
    control = document.createElement('input');
    control.type = col.tipo === 'number' ? 'number' : 'text';
    if (col.tipo === 'number') control.step = '0.01';
    if (col.placeholder) control.placeholder = col.placeholder;
    control.value = valorActual === null || valorActual === undefined ? '' : valorActual;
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
    pintarCelda(td, indice, col);
  };

  const guardar = async () => {
    if (guardando) return;
    const nuevoValor = control.value;

    // Si no cambió, cerrar sin llamar al servidor
    const actualStr = valorActual === null || valorActual === undefined ? '' : String(valorActual);
    if (String(nuevoValor) === actualStr) {
      guardando = true;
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

      planilla = data.planilla;

      // Repintar toda la fila
      const fila = document.querySelector(`tr[data-indice="${indice}"]`);
      if (fila) {
        COLUMNAS.forEach((c, idx) => {
          const celda = fila.children[idx + 1];
          if (celda) pintarCelda(celda, indice, c);
        });
        const tdNum = fila.children[0];
        const erroresEmp = erroresDeEmpleado(indice);
        tdNum.classList.toggle('fila-error', erroresEmp.length > 0);
      }

      renderizarMeta();
      renderizarResumen();
      renderizarBotones();

      // NO reabrimos el editor automáticamente.
      // Si sigue con error, la celda queda en rojo y listo.
      // El usuario decide si hace clic otra vez.
    } catch (err) {
      alert('No se pudo guardar: ' + err.message);
      pintarCelda(td, indice, col);
    }
  };

  control.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); guardar(); }
    if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
  });

  control.addEventListener('blur', () => {
    setTimeout(() => {
      if (guardando) return;
      // Si el input sigue en el DOM, guardamos
      if (td.contains(control)) guardar();
    }, 120);
  });
}

// ============================================================
// BOTONES SUPERIORES
// ============================================================

$('btn-marcar').addEventListener('click', async () => {
  try {
    const res = await fetch(
      `/api/planillas/${encodeURIComponent(planillaId)}/marcar-corregida`,
      { method: 'POST' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.mensaje || 'No se pudo marcar');

    planilla = data.planilla;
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