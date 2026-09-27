const $ = id => document.getElementById(id);
let todas = [];
let filtroActual = 'todas';
let busqueda = '';

function estadoLabel(estado) {
  return {
    pendiente: { texto: 'Pendiente', clase: 'warning'},
    corregida: { texto: 'Corregida', clase: 'success'},
    completada: { texto: 'Completada', clase: 'success'}
  }[estado] || { texto: estado, clase: ''};
}

function fechaBonita(iso) {
  const d = new Date(iso);
  return d.toLocaleString('es', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function renderizar() {
  const lista = $('list');
  lista.innerHTML = '';

  const filtradas = todas.filter(p => {
    if (filtroActual !== 'todas' && p.estado !== filtroActual) return false;
    if (busqueda) {
      const q = busqueda.toLowerCase();
      return (
        p.nombreArchivo.toLowerCase().includes(q) ||
        p.nombreEmpresa.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  $('empty').hidden = filtradas.length !== 0;

  for (const p of filtradas) {
    const { texto, clase, icono } = estadoLabel(p.estado);
    const card = document.createElement('div');
    card.className = 'planilla-card';
const botones = [];
if (p.estado === 'pendiente') {
  botones.push(`<a class="primary" href="revision.html?id=${encodeURIComponent(p.id)}">Revisar</a>`);
} else {
  botones.push(`<a class="primary" href="revision.html?id=${encodeURIComponent(p.id)}">Ver</a>`);
  botones.push(`<a class="ghost" href="/api/planillas/${encodeURIComponent(p.id)}/descargar">Descargar</a>`);
}
botones.push(`<button class="danger" data-eliminar="${escapeHtml(p.id)}">Eliminar</button>`);

    card.innerHTML = `
      <div class="planilla-icon">▤</div>
      <div class="planilla-body">
        <strong>${escapeHtml(p.nombreArchivo)}</strong>
        <span class="planilla-meta">
          ${escapeHtml(p.nombreEmpresa)} · ${escapeHtml(p.periodo)} · ${p.totalEmpleados} empleados · ${p.totalErrores} errores
        </span>
        <span class="planilla-meta small">${fechaBonita(p.fechaCarga)} · ID: ${escapeHtml(p.id)}</span>
      </div>
      <div class="planilla-status ${clase}"> ${texto}</div>
      <div class="planilla-actions">${botones.join('')}</div>
    `;
    lista.appendChild(card);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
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
    const data = await res.json();
    todas = data.planillas || [];
    renderizar();
  } catch (err) {
    $('empty').hidden = false;
    $('empty').textContent = 'No se pudo cargar el historial: ' + err.message;
  }
}

cargar();