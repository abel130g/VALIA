const $ = id => document.getElementById(id);
let todas = [];
let filtroActual = 'todas';
let busqueda = '';

function estadoLabel(estado) {
  return {
    pendiente: { texto: 'Pendiente', clase: 'warning'},
    corregida: { texto: 'Corregida', clase: 'info'},
    completada: { texto: 'Completada', clase: 'success'},
    rechazada: { texto: 'Rechazada', clase: 'error'}
  }[estado] || { texto: estado || 'Sin estado', clase: ''};
}

/** "2 errores · 1 anomalía CSS" o "Sin errores ni anomalías". */
function resumenProblemas(p) {
  const e = Number(p.totalErrores || 0);
  const a = Number(p.totalAnomalias || 0);
  if (e === 0 && a === 0) return 'Sin errores ni anomalías';
  const partes = [];
  if (e > 0) partes.push(`${e} ${e === 1 ? 'error' : 'errores'}`);
  if (a > 0) partes.push(`${a} ${a === 1 ? 'anomalía CSS' : 'anomalías CSS'}`);
  return partes.join(' · ');
}

let avisoTimer = null;
function aviso(mensaje, tipo = 'error') {
  const el = $('aviso');
  clearTimeout(avisoTimer);
  if (!mensaje) { el.hidden = true; el.textContent = ''; return; }
  el.className = `aviso dashboard-aviso ${tipo}`;
  el.textContent = mensaje;
  el.hidden = false;
  if (tipo === 'success') avisoTimer = setTimeout(() => aviso(''), 6000);
}

function fechaBonita(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
  return d.toLocaleString('es-PA', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function actualizarResumen() {
  const conteos = {
    total: todas.length,
    pendiente: todas.filter(p => p.estado === 'pendiente').length,
    corregida: todas.filter(p => p.estado === 'corregida').length,
    completada: todas.filter(p => p.estado === 'completada').length,
    rechazada: todas.filter(p => p.estado === 'rechazada').length,
  };

  $('metric-total').textContent = conteos.total;
  $('metric-pendiente').textContent = conteos.pendiente;
  $('metric-corregida').textContent = conteos.corregida;
  $('metric-completada').textContent = conteos.completada;

  $('filter-total').textContent = conteos.total;
  $('filter-pendiente').textContent = conteos.pendiente;
  $('filter-corregida').textContent = conteos.corregida;
  $('filter-completada').textContent = conteos.completada;
  $('filter-rechazada').textContent = conteos.rechazada;

  actualizarAtencion(conteos);
}

function actualizarAtencion(conteos) {
  const card = $('attention-card');
  const pendientes = todas.filter(p => p.estado === 'pendiente');
  const rechazadas = todas.filter(p => p.estado === 'rechazada');
  const total = pendientes.length + rechazadas.length;

  card.hidden = total === 0;
  if (total === 0) return;

  const primera = pendientes[0] || rechazadas[0];
  const titulo = $('attention-title');
  const copy = $('attention-copy');
  const action = $('attention-action');

  if (pendientes.length > 0 && rechazadas.length > 0) {
    titulo.textContent = `${total} planillas requieren tu atención`;
    copy.textContent = `${pendientes.length} pendiente${pendientes.length === 1 ? '' : 's'} y ${rechazadas.length} rechazada${rechazadas.length === 1 ? '' : 's'}. Revisa su estado antes de continuar.`;
  } else if (pendientes.length > 0) {
    titulo.textContent = pendientes.length === 1
      ? '1 planilla requiere tu atención'
      : `${pendientes.length} planillas requieren tu atención`;
    copy.textContent = 'Revisa las inconsistencias detectadas antes de continuar con el procesamiento.';
  } else {
    titulo.textContent = rechazadas.length === 1
      ? '1 planilla fue rechazada'
      : `${rechazadas.length} planillas fueron rechazadas`;
    copy.textContent = 'Consulta el detalle para conocer el motivo y determinar el siguiente paso.';
  }

  action.href = `revision.html?id=${encodeURIComponent(primera.id)}`;
  action.innerHTML = primera.estado === 'pendiente'
    ? 'Revisar pendiente <span aria-hidden="true">→</span>'
    : 'Ver planilla <span aria-hidden="true">→</span>';
}

function renderizarVacio(hayResultados) {
  const empty = $('empty');
  const action = $('empty-action');
  empty.hidden = hayResultados;
  if (hayResultados) return;

  if (todas.length === 0) {
    $('empty-title').textContent = 'Todavía no hay planillas.';
    $('empty-copy').textContent = 'Carga tu primera planilla para comenzar a construir el historial de tu organización.';
    action.hidden = false;
  } else {
    $('empty-title').textContent = 'No encontramos coincidencias.';
    $('empty-copy').textContent = 'Prueba otro término de búsqueda o cambia el filtro seleccionado.';
    action.hidden = true;
  }
}

function iconoDocumento() {
  return `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
      <path d="M6 2h9l5 5v15H6z"></path>
      <path d="M14 2v6h6"></path>
      <path d="M9 13h6M9 17h6"></path>
    </svg>`;
}

function renderizar() {
  const lista = $('list');
  lista.innerHTML = '';

  const filtradas = todas.filter(p => {
    if (filtroActual !== 'todas' && p.estado !== filtroActual) return false;
    if (busqueda) {
      const q = busqueda.toLowerCase();
      return (
        String(p.nombreArchivo || '').toLowerCase().includes(q) ||
        String(p.nombreEmpresa || '').toLowerCase().includes(q) ||
        String(p.id || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  renderizarVacio(filtradas.length !== 0);

  for (const p of filtradas) {
    const { texto, clase } = estadoLabel(p.estado);
    const integridad = window.ValiaIntegridad;
    const alterada = integridad ? integridad.esAlterada(p.integridad) : false;
    const card = document.createElement('article');
    card.className = alterada ? 'planilla-card integridad-alterada' : 'planilla-card';

    const botones = [];
    if (p.estado === 'pendiente') {
      botones.push(`<a class="primary" href="revision.html?id=${encodeURIComponent(p.id)}">Revisar</a>`);
    } else if (p.estado === 'rechazada' || alterada) {
      botones.push(`<a class="primary" href="revision.html?id=${encodeURIComponent(p.id)}">Ver detalle</a>`);
    } else {
      botones.push(`<a class="primary" href="revision.html?id=${encodeURIComponent(p.id)}">Ver</a>`);
      botones.push(`<button type="button" class="ghost" data-descargar="${escapeHtml(p.id)}">${p.estado === 'completada' ? 'Descargar de nuevo' : 'Descargar'}</button>`);
    }

    botones.push(`
      <button class="danger icon-action" data-eliminar="${escapeHtml(p.id)}" aria-label="Eliminar ${escapeHtml(p.nombreArchivo)}" title="Eliminar planilla">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 15H6L5 6"></path><path d="M10 11v6M14 11v6"></path>
        </svg>
      </button>`);

    card.innerHTML = `
      <div class="planilla-icon">${iconoDocumento()}</div>
      <div class="planilla-body">
        <div class="planilla-title-row">
          <strong>${escapeHtml(p.nombreArchivo)}</strong>
          <span class="planilla-status ${clase}">${escapeHtml(texto)}</span>
        </div>
        <span class="planilla-meta">
          ${escapeHtml(p.nombreEmpresa)} <span>·</span> ${escapeHtml(p.periodo)} <span>·</span> ${Number(p.totalEmpleados || 0)} empleados
        </span>
        <span class="planilla-meta small">
          Subido por: <strong style="color: var(--navy);">${escapeHtml(p.subidoPor || 'Desconocido')}</strong> <span>·</span> ${fechaBonita(p.fechaCarga)}
        </span>
        <span class="planilla-meta small">
          ${resumenProblemas(p)} <span>·</span> ID ${escapeHtml(String(p.id).slice(0, 8))}…
        </span>
        ${integridad ? integridad.htmlCompacto(p.integridad) : ''}
      </div>
      <div class="planilla-actions">${botones.join('')}</div>
    `;
    lista.appendChild(card);
  }
}

document.querySelectorAll('.filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    filtroActual = btn.dataset.filter;
    renderizar();
  });
});

$('search').addEventListener('input', e => {
  busqueda = e.target.value.trim();
  renderizar();
});

async function cargar() {
  try {
    const res = await fetch('/api/planillas');
    if (!res.ok) throw await window.ValiaMensajes.errorDeRespuesta(res);
    const data = await res.json();
    todas = Array.isArray(data.planillas) ? data.planillas : [];
    actualizarResumen();
    renderizar();
  } catch (err) {
    $('empty').hidden = false;
    $('empty-action').hidden = true;
    $('empty-title').textContent = 'No se pudo cargar el historial.';
    $('empty-copy').textContent = window.ValiaMensajes.desdeExcepcion(err);
  }
}

// ============================================================
// ELIMINAR PLANILLA
// ============================================================
document.addEventListener('click', async event => {
  const btn = event.target.closest('[data-eliminar]');
  if (!btn) return;

  const id = btn.dataset.eliminar;
  const planilla = todas.find(p => p.id === id);
  const nombre = planilla?.nombreArchivo || id;

  const confirmado = confirm(
    `¿Eliminar la planilla "${nombre}"?\n\nEsta acción no se puede deshacer.`
  );
  if (!confirmado) return;

  btn.disabled = true;

  try {
    const res = await fetch(`/api/planillas/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw await window.ValiaMensajes.errorDeRespuesta(res);

    todas = todas.filter(p => p.id !== id);
    actualizarResumen();
    renderizar();
    aviso(`Se eliminó la planilla "${nombre}".`, 'success');
  } catch (err) {
    aviso(window.ValiaMensajes.desdeExcepcion(err), 'error');
    btn.disabled = false;
  }
});

// ============================================================
// DESCARGAR (fetch: si el backend rechaza, se muestra un aviso
// claro en vez de navegar a una página con JSON)
// ============================================================
document.addEventListener('click', async event => {
  const btn = event.target.closest('[data-descargar]');
  if (!btn) return;
  const id = btn.dataset.descargar;
  const texto = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Generando…';
  try {
    const nombre = await window.ValiaMensajes.descargar(`/api/planillas/${encodeURIComponent(id)}/descargar`);
    aviso(`Descarga iniciada: ${nombre}.`, 'success');
    await cargar(); // la planilla pasa a "completada"
  } catch (err) {
    aviso(window.ValiaMensajes.desdeExcepcion(err), 'error');
    btn.disabled = false;
    btn.textContent = texto;
    if (err && err.codigo === 'INTEGRIDAD_ALTERADA') cargar();
  }
});

cargar();