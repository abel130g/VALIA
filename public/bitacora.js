/**
 * VALIA · Bitácora de auditoría (PB-11 / PB-12, Sprint 7)
 *
 * Vista de solo lectura para el rol AUDITOR_CSS. Consume (src/routes/auditoria.ts):
 *
 *   GET /api/auditoria/eventos?organizacionId&tipoEvento&desde&hasta&limite
 *     → { total, eventos: [ filas en snake_case: id, planilla_id, planilla_existe,
 *         organizacion_id, organizacion, tipo_evento, descripcion, fecha_evento,
 *         tipo_actor, rol_snapshot, estado_anterior, estado_nuevo, metadata,
 *         usuario_nombres, usuario_apellidos, ip, user_agent } ] }
 *   GET /api/auditoria/organizaciones → { organizaciones: [{ id, razonSocial, ... }] }
 *
 * - La forma de cada evento la interpreta solo trazabilidad.js (Traza.normalizar).
 * - Organización, tipo y fechas se envían al servidor: así el límite (200 por
 *   defecto) se aplica sobre lo filtrado. La búsqueda de texto es local.
 * - Los eventos de una planilla borrada se conservan (migración 009): se marcan
 *   como "Eliminada" y no enlazan a un detalle que ya no existe.
 * - Nunca se muestran valores corregidos, huellas, IP ni user agent.
 */
const $ = id => document.getElementById(id);
const UI = window.ValiaUI;
const Traza = window.ValiaTrazabilidad;
const Mensajes = window.ValiaMensajes;

const RUTA_EVENTOS = '/api/auditoria/eventos';
const RUTA_ORGANIZACIONES = '/api/auditoria/organizaciones';
const LIMITE = 200; // el mismo valor por defecto del backend; se envía explícito

let registros = [];
let recibidos = 0; // eventos que devolvió el servidor, antes de ocultar los cambios de estado automáticos
let texto = '';
const filtros = { organizacionId: '', tipoEvento: '', desde: '', hasta: '' };
let peticion = 0; // descarta respuestas de filtros ya cambiados

function preparar(eventos) {
  const lista = (Array.isArray(eventos) ? eventos : [])
    .map(ev => Traza.normalizar(ev))
    .filter(Boolean)
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

  // Solo algunos eventos traen el nombre del archivo en metadata: se completa
  // con el de otro evento de la misma planilla (sin pedir nada más al servidor).
  const nombres = new Map();
  for (const r of lista) if (r.planillaId && r.archivo && !nombres.has(r.planillaId)) nombres.set(r.planillaId, r.archivo);
  for (const r of lista) if (!r.archivo && nombres.has(r.planillaId)) r.archivo = nombres.get(r.planillaId);
  return lista;
}

function eliminada(r) {
  return r.planillaExiste === false || r.tipo === 'PLANILLA_ELIMINADA';
}

function filtrar() {
  const q = texto.toLowerCase();
  if (!q) return registros;
  return registros.filter(r =>
    [r.archivo, r.organizacion, r.actor, r.rol, r.titulo, r.planillaId].some(v => String(v).toLowerCase().includes(q)));
}

function celda(...hijos) {
  const td = document.createElement('td');
  td.append(...hijos);
  return td;
}

function elemento(etiqueta, clase, contenido) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (contenido !== undefined) el.textContent = contenido;
  return el;
}

function fila(r) {
  const tr = document.createElement('tr');

  const fecha = elemento('time', 'bitacora-fecha', Traza.fechaLegible(r.fecha));
  fecha.dateTime = r.fecha;
  fecha.title = UI.haceCuanto(r.fecha);

  const evento = elemento('div', `bitacora-evento tono-${r.tono}`);
  const punto = elemento('span', 'traza-punto');
  punto.setAttribute('aria-hidden', 'true');
  punto.innerHTML = Traza.icono(r.tono); // SVG constante del módulo, sin datos externos
  const textoEvento = elemento('div');
  textoEvento.append(elemento('strong', '', r.titulo), elemento('span', '', r.detalle));
  evento.append(punto, textoEvento);

  const planilla = elemento('div', 'bitacora-planilla');
  const nombre = r.archivo || (r.planillaId ? 'Planilla' : '');
  if (nombre) {
    if (r.planillaId && !eliminada(r)) {
      const a = elemento('a', '', nombre);
      a.href = `revision.html?id=${encodeURIComponent(r.planillaId)}`;
      a.title = r.archivo || 'Ver la planilla';
      planilla.appendChild(a);
    } else {
      planilla.appendChild(elemento('span', '', nombre));
    }
  } else {
    planilla.appendChild(elemento('span', 'tenue', '—'));
  }
  if (r.planillaId) planilla.appendChild(elemento('small', 'mono', `ID ${r.planillaId.slice(0, 8)}`));
  if (r.planillaExiste === false) {
    const marca = elemento('span', 'chip error', 'Eliminada');
    marca.title = 'La planilla ya no existe; sus eventos se conservan en la bitácora.';
    planilla.appendChild(marca);
  }

  const actor = elemento('div', 'bitacora-actor');
  actor.appendChild(elemento('span', '', r.actor));
  if (r.rol) actor.appendChild(elemento('small', 'rol', r.rol));
  else actor.appendChild(elemento('small', '', r.esSistema ? 'Automático' : 'Usuario'));

  tr.append(celda(fecha), celda(evento), celda(planilla), celda(elemento('span', '', r.organizacion || '—')), celda(actor));
  return tr;
}

function vacio(titulo, detalle) {
  $('bitacora-contenedor').hidden = true;
  $('bitacora-vacio').hidden = false;
  $('bitacora-vacio-titulo').textContent = titulo;
  $('bitacora-vacio-texto').textContent = detalle;
}

function hayFiltros() {
  return Object.values(filtros).some(Boolean);
}

/** Los cambios de estado automáticos no se muestran: el contador debe cuadrar con el límite del servidor. */
function notaOcultos() {
  const ocultos = recibidos - registros.length;
  return ocultos > 0 ? ` · ${ocultos} ${ocultos === 1 ? 'cambio de estado automático oculto' : 'cambios de estado automáticos ocultos'} de ${recibidos} recibidos` : '';
}

function renderizar() {
  const lista = filtrar();
  $('bitacora-contenedor').setAttribute('aria-busy', 'false');
  $('bitacora-sub').textContent = registros.length === lista.length
    ? `${lista.length} ${lista.length === 1 ? 'evento visible' : 'eventos visibles'}${hayFiltros() ? ' con los filtros actuales' : ''}${notaOcultos()}`
    : `${lista.length} de ${registros.length} eventos visibles${notaOcultos()}`;
  $('bitacora-limpiar').hidden = !hayFiltros();

  if (lista.length === 0) {
    vacio(
      registros.length || hayFiltros() ? 'No encontramos coincidencias.' : 'Aún no hay eventos registrados.',
      registros.length || hayFiltros()
        ? 'Prueba otro término de búsqueda o ajusta los filtros de organización, tipo y fecha.'
        : 'Cuando ocurra una carga, corrección, descarga o borrado aparecerá aquí.'
    );
    return;
  }

  $('bitacora-vacio').hidden = true;
  $('bitacora-contenedor').hidden = false;
  $('bitacora-cuerpo').replaceChildren(...lista.map(fila));
}

/** Aviso cuando el servidor devolvió exactamente el límite: puede haber eventos más antiguos. */
function avisarLimite(total) {
  const el = $('bitacora-limite');
  el.hidden = total < LIMITE;
  if (!el.hidden) {
    el.textContent = `El servidor devolvió los ${LIMITE} eventos más recientes${recibidos > registros.length ? ` y ${recibidos - registros.length} son cambios de estado automáticos que no se muestran` : ''}. Puede haber más: acota por organización, tipo de evento o fechas para ver los anteriores.`;
  }
}

/** Tipos de evento del catálogo (no los "presentes"): el filtro se aplica en el servidor. */
function llenarTipos() {
  const select = $('bitacora-tipo');
  const opciones = Object.entries(Traza.CATALOGO)
    .sort((a, b) => a[1].titulo.localeCompare(b[1].titulo, 'es'))
    .map(([valor, def]) => {
      const op = document.createElement('option');
      op.value = valor;
      op.textContent = def.titulo;
      return op;
    });
  select.replaceChildren(select.options[0], ...opciones);
}

async function llenarOrganizaciones() {
  try {
    const res = await fetch(RUTA_ORGANIZACIONES);
    if (!res.ok) throw await Mensajes.errorDeRespuesta(res);
    const data = await res.json();
    const select = $('bitacora-organizacion');
    const opciones = (Array.isArray(data.organizaciones) ? data.organizaciones : []).map(o => {
      const op = document.createElement('option');
      op.value = o.id;
      op.textContent = o.razonSocial || 'Organización';
      return op;
    });
    select.replaceChildren(select.options[0], ...opciones);
  } catch {
    $('bitacora-organizacion').disabled = true;
    UI.toast('No se pudo cargar la lista de organizaciones. El filtro por organización no está disponible.', 'warning', { clave: 'bitacora-org' });
  }
}

function urlEventos() {
  const q = new URLSearchParams({ limite: String(LIMITE) });
  for (const [clave, valor] of Object.entries(filtros)) if (valor) q.set(clave, valor);
  return `${RUTA_EVENTOS}?${q}`;
}

async function cargar() {
  const mia = ++peticion;
  $('bitacora-contenedor').setAttribute('aria-busy', 'true');
  try {
    const res = await fetch(urlEventos());
    if (mia !== peticion) return;
    if (!res.ok) throw await Mensajes.errorDeRespuesta(res);
    const data = await res.json();
    if (mia !== peticion) return;
    const primera = registros.length === 0;
    registros = preparar(data.eventos);
    recibidos = Array.isArray(data.eventos) ? data.eventos.length : 0;
    avisarLimite(recibidos);
    renderizar();
    if (primera) UI.escalonar($('bitacora-cuerpo').rows, 8);
  } catch (err) {
    if (mia !== peticion) return;
    registros = [];
    recibidos = 0;
    $('bitacora-limite').hidden = true;
    $('bitacora-sub').textContent = 'No disponible';
    // 400: filtro inválido (p. ej. "desde" posterior a "hasta"): el mensaje del servidor lo explica.
    vacio(err && err.status === 400 ? 'Revisa los filtros.' : 'No se pudo cargar la bitácora.', Mensajes.desdeExcepcion(err));
  }
}

$('bitacora-buscar').addEventListener('input', e => { texto = e.target.value.trim(); renderizar(); });

const CONTROLES = {
  organizacionId: 'bitacora-organizacion',
  tipoEvento: 'bitacora-tipo',
  desde: 'bitacora-desde',
  hasta: 'bitacora-hasta'
};

for (const [clave, id] of Object.entries(CONTROLES)) {
  $(id).addEventListener('change', e => {
    filtros[clave] = e.target.value;
    // Las fechas se validan en el servidor; aquí solo se evita un rango invertido evidente.
    if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) {
      UI.toast('La fecha «Desde» no puede ser posterior a «Hasta».', 'warning', { clave: 'bitacora-fechas' });
      return;
    }
    cargar();
  });
}

$('bitacora-filtros').addEventListener('submit', e => e.preventDefault());

$('bitacora-limpiar').addEventListener('click', () => {
  for (const [clave, id] of Object.entries(CONTROLES)) { filtros[clave] = ''; $(id).value = ''; }
  cargar();
  $('bitacora-organizacion').focus();
});

// Solo el auditor consulta /api/auditoria/*; a los demás auth.js los redirige al historial.
window.ValiaAuth.listo.then(usuario => {
  if (!usuario || !window.ValiaAuth.esAuditor(usuario)) return;
  llenarTipos();
  llenarOrganizaciones();
  cargar();
});
