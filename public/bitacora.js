/**
 * VALIA · Bitácora de auditoría (PB-11 / PB-12, Sprint 7)
 *
 * Vista de solo lectura para el rol AUDITOR_CSS. Consume el endpoint propuesto en
 * docs/sprint7/CONTRATO-API-FRONTEND-S7.md:
 *
 *   GET /api/auditoria/eventos  →  { eventos: [ { id, tipo_evento, fecha_evento, tipo_actor,
 *        usuario_nombres, usuario_apellidos, metadata, planilla_id, nombre_archivo, organizacion } ] }
 *
 * Si el backend conserva los eventos de una planilla borrada, se muestran aunque
 * la planilla ya no exista (requiere la migración 009 de Backend, PB-12).
 * Si el backend todavía no publica el endpoint, la página lo explica sin romperse.
 * Igual que en la línea de tiempo, nunca se muestran valores corregidos ni huellas.
 */
const $ = id => document.getElementById(id);
const UI = window.ValiaUI;
const Traza = window.ValiaTrazabilidad;
const Mensajes = window.ValiaMensajes;

let registros = [];
let texto = '';
let tipo = '';

function preparar(eventos) {
  return (Array.isArray(eventos) ? eventos : [])
    .map(ev => {
      const n = Traza.normalizar(ev);
      if (!n) return null;
      return {
        ...n,
        planillaId: ev.planilla_id ? String(ev.planilla_id) : '',
        archivo: typeof ev.nombre_archivo === 'string' ? ev.nombre_archivo : '',
        organizacion: typeof ev.organizacion === 'string' ? ev.organizacion : '',
        eliminada: ev.planilla_eliminada === true
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
}

function filtrar() {
  const q = texto.toLowerCase();
  return registros.filter(r => {
    if (tipo && r.tipo !== tipo) return false;
    if (!q) return true;
    return [r.archivo, r.organizacion, r.actor, r.titulo, r.planillaId].some(v => String(v).toLowerCase().includes(q));
  });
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
  if (r.archivo) {
    if (r.planillaId && !r.eliminada && r.tipo !== 'PLANILLA_ELIMINADA') {
      const a = elemento('a', '', r.archivo);
      a.href = `revision.html?id=${encodeURIComponent(r.planillaId)}`;
      planilla.appendChild(a);
    } else {
      planilla.appendChild(elemento('span', '', r.archivo));
    }
  } else {
    planilla.appendChild(elemento('span', 'tenue', '—'));
  }
  if (r.planillaId) planilla.appendChild(elemento('small', 'mono', `ID ${r.planillaId.slice(0, 8)}`));

  const actor = elemento('div', 'bitacora-actor');
  actor.append(elemento('span', '', r.actor), elemento('small', '', r.esSistema ? 'Automático' : 'Usuario'));

  tr.append(celda(fecha), celda(evento), celda(planilla), celda(elemento('span', '', r.organizacion || '—')), celda(actor));
  return tr;
}

function vacio(titulo, detalle) {
  $('bitacora-contenedor').hidden = true;
  $('bitacora-vacio').hidden = false;
  $('bitacora-vacio-titulo').textContent = titulo;
  $('bitacora-vacio-texto').textContent = detalle;
}

function renderizar() {
  const lista = filtrar();
  $('bitacora-contenedor').setAttribute('aria-busy', 'false');
  $('bitacora-sub').textContent = registros.length === lista.length
    ? `${lista.length} ${lista.length === 1 ? 'evento registrado' : 'eventos registrados'}`
    : `${lista.length} de ${registros.length} eventos`;

  if (lista.length === 0) {
    vacio(
      registros.length ? 'No encontramos coincidencias.' : 'Aún no hay eventos registrados.',
      registros.length ? 'Prueba otro término de búsqueda o cambia el tipo de evento.' : 'Cuando ocurra una carga, corrección, descarga o borrado aparecerá aquí.'
    );
    return;
  }

  $('bitacora-vacio').hidden = true;
  $('bitacora-contenedor').hidden = false;
  $('bitacora-cuerpo').replaceChildren(...lista.map(fila));
}

function llenarTipos() {
  const select = $('bitacora-tipo');
  const presentes = new Map();
  for (const r of registros) if (!presentes.has(r.tipo)) presentes.set(r.tipo, r.titulo);
  for (const [valor, titulo] of [...presentes].sort((a, b) => a[1].localeCompare(b[1], 'es'))) {
    const op = document.createElement('option');
    op.value = valor;
    op.textContent = titulo;
    select.appendChild(op);
  }
}

$('bitacora-buscar').addEventListener('input', e => { texto = e.target.value.trim(); renderizar(); });
$('bitacora-tipo').addEventListener('change', e => { tipo = e.target.value; renderizar(); });

async function cargar() {
  try {
    const res = await fetch('/api/auditoria/eventos');
    if (res.status === 404) {
      $('bitacora-sub').textContent = 'No disponible';
      vacio('La bitácora aún no está disponible.', 'El servicio de consulta de eventos se publicará con el rol auditor (PB-11). Mientras tanto, la actividad de cada planilla se ve en su página de revisión.');
      return;
    }
    if (!res.ok) throw await Mensajes.errorDeRespuesta(res);
    const data = await res.json();
    registros = preparar(data.eventos);
    llenarTipos();
    renderizar();
    UI.escalonar($('bitacora-cuerpo').rows, 8);
  } catch (err) {
    $('bitacora-sub').textContent = 'No disponible';
    vacio('No se pudo cargar la bitácora.', Mensajes.desdeExcepcion(err));
  }
}

cargar();
