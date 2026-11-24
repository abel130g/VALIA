const $ = id => document.getElementById(id);
const UI = window.ValiaUI;

let todas = [];
let filtroActual = 'todas';
let busqueda = '';
let primeraCarga = true;
let pagina = 1;
let claveFiltros = ''; // al cambiar cualquier filtro se vuelve a la primera página
const POR_PAGINA = 20;

// Rutas por rol (PB-11): el auditor solo usa /api/auditoria/*, la empresa solo /api/planillas*.
const RUTAS = {
  empresa: '/api/planillas',
  auditor: '/api/auditoria/planillas',
  organizaciones: '/api/auditoria/organizaciones'
};

// Organizaciones del filtro (solo auditor): [{ id, razonSocial, totalPlanillas, ... }].
let organizaciones = [];

// Filtros de supervisión (solo auditor): organización (id), integridad y fecha de carga.
let filtroOrganizacion = '';
let filtroIntegridad = '';
let filtroDesde = '';
let filtroHasta = '';

function esAuditor() {
  return !!(window.ValiaAuth && window.ValiaAuth.esAuditor());
}

function estadoLabel(estado) {
  return {
    pendiente: { texto: 'Pendiente', clase: 'warning', ayuda: 'Tiene errores o anomalías por corregir.' },
    corregida: { texto: 'Corregida', clase: 'info', ayuda: 'Sin errores pendientes: lista para descargar el Excel SIPE.' },
    completada: { texto: 'Completada', clase: 'success', ayuda: 'El Excel SIPE ya se generó. Solo lectura.' },
    rechazada: { texto: 'Rechazada', clase: 'error', ayuda: 'No se puede editar ni descargar.' }
  }[estado] || { texto: estado || 'Sin estado', clase: '', ayuda: '' };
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

function tieneProblemas(p) {
  return Number(p.totalErrores || 0) + Number(p.totalAnomalias || 0) > 0;
}

function aviso(mensaje, tipo = 'error') {
  if (mensaje) UI.toast(mensaje, tipo);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function extension(nombre) {
  const m = /\.([a-z0-9]+)$/i.exec(String(nombre || ''));
  return m ? m[1].toLowerCase().slice(0, 4) : 'doc';
}

// ============================================================
// FILTROS DEL AUDITOR (HU-11 / PB-11): organización, integridad
// y fecha de carga. El backend los admite como parámetros, pero se
// aplican en el navegador sobre la lista completa: así las cifras
// por estado y el "N de M planillas" siguen siendo exactos.
// ============================================================

function claveIntegridad(p) {
  return window.ValiaIntegridad ? window.ValiaIntegridad.clave(p.integridad) : 'sin_verificar';
}

/** "AAAA-MM-DD" de un input date → Date en hora local (inicio o final del día). */
function limiteDia(valor, finalDelDia) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor || '');
  if (!m) return null;
  const fecha = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (finalDelDia) fecha.setHours(23, 59, 59, 999);
  return fecha;
}

function hayFiltrosAuditor() {
  return esAuditor() && !!(filtroOrganizacion || filtroIntegridad || filtroDesde || filtroHasta);
}

/** Solo filtra al auditor: un usuario normal nunca queda filtrado por controles que no ve. */
function pasaFiltrosAuditor(p) {
  if (!esAuditor()) return true;
  if (filtroOrganizacion && p.organizacionId !== filtroOrganizacion) return false;
  if (filtroIntegridad && claveIntegridad(p) !== filtroIntegridad) return false;
  const desde = limiteDia(filtroDesde, false);
  const hasta = limiteDia(filtroHasta, true);
  if (desde || hasta) {
    const t = new Date(p.fechaCarga).getTime();
    if (Number.isNaN(t)) return false;
    if (desde && t < desde.getTime()) return false;
    if (hasta && t > hasta.getTime()) return false;
  }
  return true;
}

/**
 * Rellena el select con GET /api/auditoria/organizaciones (incluye las que aún no
 * tienen planillas). El valor es el id; el filtro compara con `organizacionId`.
 */
function poblarOrganizaciones() {
  const select = $('filtro-organizacion');
  if (!select) return;
  const opciones = organizaciones.map(o => {
    const opcion = document.createElement('option');
    const n = Number(o.totalPlanillas || 0);
    opcion.value = o.id;
    opcion.textContent = `${o.razonSocial || 'Organización'} · ${n} ${n === 1 ? 'planilla' : 'planillas'}`;
    return opcion;
  });
  select.replaceChildren(select.options[0], ...opciones);
  if (filtroOrganizacion && !organizaciones.some(o => o.id === filtroOrganizacion)) filtroOrganizacion = '';
  select.value = filtroOrganizacion;
}

// ============================================================
// RESUMEN
// ============================================================

function actualizarResumen() {
  const conteos = {
    total: todas.length,
    pendiente: todas.filter(p => p.estado === 'pendiente').length,
    corregida: todas.filter(p => p.estado === 'corregida').length,
    completada: todas.filter(p => p.estado === 'completada').length,
    rechazada: todas.filter(p => p.estado === 'rechazada').length,
  };

  // El conteo animado solo ocurre en la primera carga, nunca al filtrar o eliminar.
  const fijar = (id, valor) => {
    if (primeraCarga) UI.contar($(id), valor);
    else $(id).textContent = valor;
  };

  fijar('metric-total', conteos.total);
  fijar('metric-pendiente', conteos.pendiente);
  fijar('metric-corregida', conteos.corregida);
  fijar('metric-completada', conteos.completada);

  // Barra de reparto por estado (decorativa: las cifras ya lo dicen en texto).
  document.querySelectorAll('#metricas-barra i').forEach(seg => {
    seg.style.setProperty('--peso', String(conteos[seg.dataset.seg] || 0));
  });

  actualizarCuentas();
  actualizarAtencion();
}

/**
 * Cifras del filtro por estado y subtítulo del historial. Para el auditor
 * reflejan los filtros de organización, integridad y fecha (no la búsqueda
 * ni el propio estado); la franja de métricas sigue contando todas.
 */
function actualizarCuentas() {
  const base = esAuditor() ? todas.filter(pasaFiltrosAuditor) : todas;
  const contar = estado => base.filter(p => p.estado === estado).length;

  $('filter-total').textContent = base.length;
  $('filter-pendiente').textContent = contar('pendiente');
  $('filter-corregida').textContent = contar('corregida');
  $('filter-completada').textContent = contar('completada');
  $('filter-rechazada').textContent = contar('rechazada');

  const activos = hayFiltrosAuditor();
  $('historial-sub').textContent = activos
    ? `${base.length} de ${todas.length} planillas`
    : todas.length === 1
      ? '1 planilla registrada'
      : `${todas.length} planillas registradas`;

  const limpiar = $('filtros-limpiar');
  if (limpiar) limpiar.hidden = !activos;
}

/** "Exportar CSV" se habilita cuando hay algo que exportar con los filtros actuales. */
function actualizarExportar(visibles) {
  const btn = $('exportar-csv');
  if (!btn) return;
  btn.disabled = !esAuditor() || visibles === 0;
  btn.querySelector('span').textContent = esAuditor() && visibles > 0 && visibles !== todas.length
    ? `Exportar CSV (${visibles})`
    : 'Exportar CSV';
}

function actualizarAtencion() {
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
  const auditor = esAuditor();

  if (pendientes.length > 0 && rechazadas.length > 0) {
    titulo.textContent = auditor ? `${total} planillas con observaciones` : `${total} planillas requieren tu atención`;
    copy.textContent = `${pendientes.length} pendiente${pendientes.length === 1 ? '' : 's'} y ${rechazadas.length} rechazada${rechazadas.length === 1 ? '' : 's'}. Revisa su estado antes de continuar.`;
  } else if (pendientes.length > 0) {
    titulo.textContent = pendientes.length === 1
      ? (auditor ? '1 planilla pendiente de corrección' : '1 planilla requiere tu atención')
      : (auditor ? `${pendientes.length} planillas pendientes de corrección` : `${pendientes.length} planillas requieren tu atención`);
    copy.textContent = auditor
      ? 'Tienen inconsistencias detectadas que la organización aún no ha corregido.'
      : 'Revisa las inconsistencias detectadas antes de continuar con el procesamiento.';
  } else {
    titulo.textContent = rechazadas.length === 1
      ? '1 planilla fue rechazada'
      : `${rechazadas.length} planillas fueron rechazadas`;
    copy.textContent = 'Consulta el detalle para conocer el motivo y determinar el siguiente paso.';
  }

  action.href = `revision.html?id=${encodeURIComponent(primera.id)}`;
  action.dataset.abrir = primera.id;
  $('attention-action-text').textContent = primera.estado === 'pendiente' && !auditor ? 'Revisar pendiente' : 'Ver planilla';
}

function renderizarVacio(hayResultados) {
  const empty = $('empty');
  const action = $('empty-action');
  empty.hidden = hayResultados;
  if (hayResultados) return;

  if (todas.length === 0) {
    $('empty-title').textContent = 'Todavía no hay planillas.';
    $('empty-copy').textContent = esAuditor()
      ? 'Cuando una organización cargue una planilla aparecerá aquí con su estado e integridad.'
      : 'Carga tu primera planilla para comenzar a construir el historial de tu organización.';
    action.hidden = false;
  } else {
    $('empty-title').textContent = 'No encontramos coincidencias.';
    $('empty-copy').textContent = hayFiltrosAuditor()
      ? 'Prueba otro término de búsqueda o ajusta los filtros de organización, integridad y fecha.'
      : 'Prueba otro término de búsqueda o cambia el filtro seleccionado.';
    action.hidden = true;
  }
}

// ============================================================
// LISTA
// ============================================================

function filtrar() {
  return todas.filter(p => {
    if (filtroActual !== 'todas' && p.estado !== filtroActual) return false;
    if (!pasaFiltrosAuditor(p)) return false;
    if (busqueda) {
      const q = busqueda.toLowerCase();
      return (
        String(p.nombreArchivo || '').toLowerCase().includes(q) ||
        String(p.nombreEmpresa || '').toLowerCase().includes(q) ||
        String(p.organizacion || '').toLowerCase().includes(q) ||
        String(p.ruc || '').toLowerCase().includes(q) ||
        String(p.id || '').toLowerCase().includes(q)
      );
    }
    return true;
  });
}

function htmlAcciones(p, alterada) {
  const id = encodeURIComponent(p.id);
  const botones = [];

  if (esAuditor()) {
    botones.push(`<a class="primary s" href="revision.html?id=${id}" data-abrir="${escapeHtml(p.id)}">Consultar</a>`);
    return botones.join('');
  }

  if (p.estado === 'pendiente') {
    botones.push(`<a class="primary s" href="revision.html?id=${id}" data-abrir="${escapeHtml(p.id)}">Revisar</a>`);
  } else if (p.estado === 'rechazada' || alterada) {
    botones.push(`<a class="primary s" href="revision.html?id=${id}" data-abrir="${escapeHtml(p.id)}">Ver detalle</a>`);
  } else {
    botones.push(`<button type="button" class="ghost s secundaria" data-descargar="${escapeHtml(p.id)}">${UI.icono('descargar', 's')}<span>${p.estado === 'completada' ? 'Descargar de nuevo' : 'Descargar'}</span></button>`);
    botones.push(`<a class="primary s" href="revision.html?id=${id}" data-abrir="${escapeHtml(p.id)}">Ver</a>`);
  }

  // El backend no borra planillas completadas (ya tienen su Excel SIPE) ni alteradas
  // (409 PLANILLA_COMPLETADA / INTEGRIDAD_ALTERADA): no se ofrece la acción.
  if (puedeEliminar(p, alterada)) {
    botones.push(`
    <button type="button" class="danger s icon-action secundaria" data-eliminar="${escapeHtml(p.id)}" aria-label="Eliminar ${escapeHtml(p.nombreArchivo)}" title="Eliminar planilla">
      ${UI.icono('papelera', 's')}
    </button>`);
  }

  return botones.join('');
}

function puedeEliminar(p, alterada) {
  return p.estado !== 'completada' && !alterada;
}

/** Segunda línea de la fila. Empresa: empresa · período · empleados. Auditor: organización · RUC · período · empleados. */
function htmlMeta(p, sep, empleados) {
  const partes = esAuditor()
    ? [p.organizacion || 'Organización', p.ruc ? `RUC ${p.ruc}` : '', p.periodo]
    : [window.ValiaDuplicados.nombreEmpresa(p.nombreEmpresa), p.periodo];
  partes.push(`${empleados} ${empleados === 1 ? 'empleado' : 'empleados'}`);
  return partes.filter(Boolean).map(escapeHtml).join(sep);
}

/** Tercera línea. El listado del auditor no trae "subido por" (solo el detalle). */
function htmlMetaTenue(p, sep, idCorto) {
  const problemas = `<span class="${tieneProblemas(p) ? 'problema' : ''}">${resumenProblemas(p)}</span>`;
  const copiar = `<button type="button" class="id-copiar" data-copiar="${escapeHtml(p.id)}" title="Copiar ID completo" aria-label="Copiar ID de la planilla">ID ${escapeHtml(idCorto)}</button>`;
  if (esAuditor()) {
    return [problemas, p.formato ? escapeHtml(String(p.formato).toUpperCase()) : '', copiar].filter(Boolean).join(sep);
  }
  return [problemas, `Subido por ${escapeHtml(p.subidoPor || 'Desconocido')}`, copiar].join(sep);
}

function crearFila(p) {
  const { texto, clase, ayuda } = estadoLabel(p.estado);
  const integridad = window.ValiaIntegridad;
  const alterada = integridad ? integridad.esAlterada(p.integridad) : false;
  const ext = extension(p.nombreArchivo);
  const sep = '<span class="sep" aria-hidden="true">·</span>';
  const empleados = Number(p.totalEmpleados || 0);
  const idCorto = String(p.id).slice(0, 8);

  const fila = document.createElement('article');
  fila.className = alterada ? 'planilla-fila alterada' : 'planilla-fila';
  fila.dataset.id = p.id;

  fila.innerHTML = `
    <span class="archivo-tipo" data-tipo="${escapeHtml(ext)}" aria-hidden="true">${escapeHtml(ext.toUpperCase())}</span>
    <div class="planilla-cuerpo">
      <a class="planilla-nombre" href="revision.html?id=${encodeURIComponent(p.id)}" data-abrir="${escapeHtml(p.id)}" title="${escapeHtml(p.nombreArchivo)}">${escapeHtml(p.nombreArchivo)}</a>
      <span class="planilla-meta">${htmlMeta(p, sep, empleados)}</span>
      <span class="planilla-meta tenue">${htmlMetaTenue(p, sep, idCorto)}</span>
    </div>
    <span class="chip estado planilla-estado ${clase}" title="${escapeHtml(ayuda)}">${escapeHtml(texto)}</span>
    <span class="planilla-integridad">${integridad ? integridad.htmlCompacto(p.integridad, { sinVerificar: esAuditor() }) : ''}</span>
    <time class="planilla-fecha" datetime="${escapeHtml(p.fechaCarga)}" title="${escapeHtml(UI.fechaCompleta(p.fechaCarga))}">${escapeHtml(UI.haceCuanto(p.fechaCarga))}</time>
    <div class="planilla-acciones">${htmlAcciones(p, alterada)}</div>
  `;
  return fila;
}

function renderizar() {
  const lista = $('list');
  const filtradas = filtrar();

  const clave = [filtroActual, busqueda, filtroOrganizacion, filtroIntegridad, filtroDesde, filtroHasta].join('|');
  if (clave !== claveFiltros) { claveFiltros = clave; pagina = 1; }
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  pagina = Math.min(pagina, paginas);
  const inicio = (pagina - 1) * POR_PAGINA;

  lista.setAttribute('aria-busy', 'false');
  lista.replaceChildren(...filtradas.slice(inicio, inicio + POR_PAGINA).map(crearFila));
  $('paginacion').hidden = paginas === 1;
  $('pagina-texto').textContent = `${inicio + 1}–${Math.min(inicio + POR_PAGINA, filtradas.length)} de ${filtradas.length} · Página ${pagina} de ${paginas}`;
  $('pagina-ant').disabled = pagina === 1;
  $('pagina-sig').disabled = pagina === paginas;
  renderizarVacio(filtradas.length !== 0);
  actualizarCuentas();
  actualizarExportar(filtradas.length);

  if (primeraCarga) UI.escalonar(lista.children, 8);
}

function fijarFiltro(filtro) {
  filtroActual = filtro;
  document.querySelectorAll('.filter').forEach(b => {
    const activo = b.dataset.filter === filtro;
    b.classList.toggle('active', activo);
    b.setAttribute('aria-pressed', String(activo));
  });
  document.querySelectorAll('.metrica').forEach(m => {
    m.setAttribute('aria-pressed', String(m.dataset.metrica === filtro));
  });
  renderizar();
}

document.querySelectorAll('.filter').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.filter === filtroActual) return;
    UI.transicion(() => fijarFiltro(btn.dataset.filter));
  });
});

// Cada cifra del resumen funciona también como filtro.
document.querySelectorAll('.metrica').forEach(btn => {
  btn.setAttribute('aria-pressed', String(btn.dataset.metrica === filtroActual));
  btn.addEventListener('click', () => {
    if (btn.dataset.metrica === filtroActual) return;
    UI.transicion(() => fijarFiltro(btn.dataset.metrica));
  });
});

for (const [id, paso] of [['pagina-ant', -1], ['pagina-sig', 1]]) {
  $(id).addEventListener('click', () => {
    pagina += paso;
    renderizar();
    $('historial-title').scrollIntoView({ block: 'start' });
  });
}

$('search').addEventListener('input', e => {
  busqueda = e.target.value.trim();
  renderizar();
});

// Filtros del auditor: como el buscador, renderizan directamente.
$('filtro-organizacion').addEventListener('change', e => { filtroOrganizacion = e.target.value; renderizar(); });
$('filtro-integridad').addEventListener('change', e => { filtroIntegridad = e.target.value; renderizar(); });
$('filtro-desde').addEventListener('change', e => { filtroDesde = e.target.value; renderizar(); });
$('filtro-hasta').addEventListener('change', e => { filtroHasta = e.target.value; renderizar(); });

$('filtros-limpiar').addEventListener('click', () => {
  filtroOrganizacion = filtroIntegridad = filtroDesde = filtroHasta = '';
  ['filtro-organizacion', 'filtro-integridad', 'filtro-desde', 'filtro-hasta'].forEach(id => { $(id).value = ''; });
  renderizar();
  // El botón se oculta al limpiar: el foco pasa al primer filtro.
  $('filtro-organizacion').focus();
});

async function pedirJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw await window.ValiaMensajes.errorDeRespuesta(res);
  return res.json();
}

/**
 * Auditor: listado transversal y organizaciones en paralelo. Si fallan las
 * organizaciones, el historial se muestra igual y el filtro queda solo con "Todas".
 */
async function cargarAuditor() {
  const [planillas, orgs] = await Promise.all([
    pedirJSON(RUTAS.auditor),
    pedirJSON(RUTAS.organizaciones).catch(() => {
      aviso('No se pudo cargar la lista de organizaciones. El filtro por organización no está disponible.', 'warning');
      return null;
    })
  ]);
  organizaciones = orgs && Array.isArray(orgs.organizaciones) ? orgs.organizaciones : [];
  return Array.isArray(planillas.planillas) ? planillas.planillas : [];
}

async function cargar() {
  try {
    if (esAuditor()) {
      todas = await cargarAuditor();
    } else {
      const data = await pedirJSON(RUTAS.empresa);
      todas = Array.isArray(data.planillas) ? data.planillas : [];
    }
    poblarOrganizaciones();
    actualizarResumen();
    renderizar();
  } catch (err) {
    $('list').replaceChildren();
    $('list').setAttribute('aria-busy', 'false');
    $('empty').hidden = false;
    $('empty-action').hidden = true;
    $('empty-title').textContent = 'No se pudo cargar el historial.';
    $('empty-copy').textContent = window.ValiaMensajes.desdeExcepcion(err);
  } finally {
    primeraCarga = false;
  }
}

// ============================================================
// ABRIR (continuidad: el nombre del archivo viaja a la revisión)
// ============================================================
document.addEventListener('click', event => {
  const enlace = event.target.closest('[data-abrir]');
  if (!enlace) return;
  const planilla = todas.find(p => p.id === enlace.dataset.abrir);
  if (!planilla) return;
  try { sessionStorage.setItem(`valia:titulo:${planilla.id}`, planilla.nombreArchivo || ''); } catch { /* sin almacenamiento */ }
  const nombre = enlace.closest('.planilla-fila')?.querySelector('.planilla-nombre');
  if (nombre) nombre.style.viewTransitionName = 'titulo-planilla';
});

// Si se vuelve con el botón Atrás, se quita el nombre para no duplicarlo.
window.addEventListener('pageshow', () => {
  document.querySelectorAll('.planilla-nombre').forEach(n => { n.style.viewTransitionName = ''; });
});

// ============================================================
// COPIAR ID
// ============================================================
document.addEventListener('click', event => {
  const btn = event.target.closest('[data-copiar]');
  if (btn) UI.copiar(btn.dataset.copiar, 'ID de la planilla copiado.');
});

// ============================================================
// ELIMINAR PLANILLA
// ============================================================
document.addEventListener('click', async event => {
  const btn = event.target.closest('[data-eliminar]');
  if (!btn) return;

  if (esAuditor()) return; // el botón no existe para el auditor; defensa adicional

  const id = btn.dataset.eliminar;
  const planilla = todas.find(p => p.id === id);
  const nombre = planilla?.nombreArchivo || id;

  const confirmado = await UI.confirmar({
    titulo: '¿Eliminar esta planilla?',
    texto: `Se eliminará «${nombre}». Esta acción no se puede deshacer.`,
    nota: 'El borrado queda registrado en la bitácora de auditoría, junto con la actividad anterior de la planilla.',
    confirmar: 'Eliminar planilla',
    peligro: true
  });
  if (!confirmado) { btn.focus(); return; }

  btn.disabled = true;

  try {
    const res = await fetch(`${RUTAS.empresa}/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw await window.ValiaMensajes.errorDeRespuesta(res);

    todas = todas.filter(p => p.id !== id);
    actualizarResumen();
    renderizar();
    aviso(`Se eliminó la planilla "${nombre}".`, 'success');
  } catch (err) {
    // 409 PLANILLA_COMPLETADA / INTEGRIDAD_ALTERADA: se muestra el mensaje del servidor
    // y se recarga, porque el estado de la planilla cambió desde que se pintó la lista.
    aviso(window.ValiaMensajes.desdeExcepcion(err), err && err.status === 409 ? 'warning' : 'error');
    if (err && err.status === 409) cargar();
    else btn.disabled = false;
  }
});

// ============================================================
// EXPORTAR CSV (HU-11, solo auditor). Se genera en el navegador
// con lo que se ve: filtros de estado, organización, integridad,
// fecha y búsqueda incluidos.
// ============================================================

const COLUMNAS_CSV = [
  { titulo: 'Organización', valor: p => p.organizacion },
  { titulo: 'RUC', valor: p => p.ruc },
  { titulo: 'Período', valor: p => p.periodo },
  { titulo: 'Archivo', valor: p => p.nombreArchivo },
  { titulo: 'Fecha de carga', valor: p => window.ValiaExportar.fechaHora(p.fechaCarga) },
  { titulo: 'Estado', valor: p => estadoLabel(p.estado).texto },
  { titulo: 'Integridad', valor: p => window.ValiaIntegridad ? window.ValiaIntegridad.etiqueta(p.integridad) : '' },
  { titulo: 'Empleados', valor: p => Number(p.totalEmpleados || 0) },
  { titulo: 'Errores', valor: p => Number(p.totalErrores || 0) },
  { titulo: 'Anomalías', valor: p => Number(p.totalAnomalias || 0) }
];

$('exportar-csv').addEventListener('click', () => {
  if (!esAuditor() || !window.ValiaExportar) return;
  const filas = filtrar();
  if (!filas.length) return;
  const hoy = window.ValiaExportar.fechaHora(new Date().toISOString()).slice(0, 10);
  const nombre = `VALIA_planillas_${hoy}.csv`;
  window.ValiaExportar.descargar(window.ValiaExportar.csv(COLUMNAS_CSV, filas), nombre);
  aviso(`Se exportaron ${filas.length} ${filas.length === 1 ? 'planilla' : 'planillas'} a ${nombre}.`, 'success');
});

// ============================================================
// DESCARGAR (fetch: si el backend rechaza, se muestra un aviso
// claro en vez de navegar a una página con JSON)
// ============================================================
document.addEventListener('click', async event => {
  const btn = event.target.closest('[data-descargar]');
  if (!btn) return;
  const id = btn.dataset.descargar;
  const etiqueta = btn.querySelector('span');
  const texto = etiqueta.textContent;
  btn.disabled = true;
  etiqueta.textContent = 'Generando…';
  try {
    const nombre = await window.ValiaMensajes.descargar(`/api/planillas/${encodeURIComponent(id)}/descargar`);
    aviso(`Descarga iniciada: ${nombre}.`, 'success');
    await cargar(); // la planilla pasa a "completada"
  } catch (err) {
    aviso(window.ValiaMensajes.desdeExcepcion(err), 'error');
    btn.disabled = false;
    etiqueta.textContent = texto;
    if (err && err.codigo === 'INTEGRIDAD_ALTERADA') cargar();
  }
});

// ============================================================
// VISTA DEL AUDITOR (PB-11): consulta transversal, solo lectura
// ============================================================
function aplicarVistaAuditor() {
  if (!esAuditor()) return;
  $('hist-rotulo').textContent = 'Consulta transversal';
  $('hist-titulo').firstChild.textContent = 'Planillas de todas las organizaciones';
  $('hist-intro').textContent = 'Consulta el estado, la integridad y la actividad de cada planilla. Tu acceso es de solo lectura.';
  $('search').placeholder = 'Buscar por archivo, organización, RUC o ID…';
}

// Primero se conoce el rol (auth.js) y después se pide el historial a la ruta que le corresponde.
UI.esqueletos($('list'), 4, 'fila-esqueleto');
window.ValiaAuth.listo.then(usuario => {
  if (!usuario) return; // sin sesión: auth.js ya redirige al inicio de sesión
  aplicarVistaAuditor();
  cargar();
});
