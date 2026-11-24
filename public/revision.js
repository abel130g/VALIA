const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const planillaId = params.get('id');

let planilla = null;
let eventos = [];
let trazaExpandida = false;
let editorActivo = false;
let modoEdicion = false;
let problemasPrevios = null;   // para detectar el paso a "0 errores"
let integridadPintada = false; // el sello se dibuja solo la primera vez
let idsEventosVistos = null;   // para resaltar eventos nuevos
let posicionError = -1;

const Mensajes = window.ValiaMensajes;
const Traza = window.ValiaTrazabilidad;
const UI = window.ValiaUI;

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

function plural(n, uno, varios) { return `${n} ${n === 1 ? uno : varios}`; }

function esAuditor() {
  return !!(window.ValiaAuth && window.ValiaAuth.esAuditor());
}

// Rutas por rol (PB-11). El auditor lee /api/auditoria/planillas/:id (detalle sin
// empleados) y su bitácora; la empresa, /api/planillas/:id con los registros.
// Ninguno de los dos llama a las rutas del otro.
function rutaDetalle() {
  const id = encodeURIComponent(planillaId);
  return esAuditor() ? `/api/auditoria/planillas/${id}` : `/api/planillas/${id}`;
}

function rutaEventos() {
  return `${rutaDetalle()}/eventos`;
}

// ============================================================
// AVISOS (flotantes; nunca alert() del navegador)
// ============================================================

function aviso(mensaje, tipo = 'error') {
  if (mensaje) UI.toast(mensaje, tipo); // textContent: nunca se interpreta HTML del servidor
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

/**
 * Cuota patronal (PB-19). El backend no envía una "tasa de la planilla": cada
 * verificación por trabajador (`verificacionCSS[i].conceptos`) trae un concepto
 * `cuotaPatronal` con `tasaPorcentaje` (null si el documento no indica el
 * período), `declarado`, `calculado` y `estado` (OK | Anomalía | No verificable).
 * Aquí solo se resume lo que llegó; el frontend no calcula ni decide la tasa.
 * null = planilla anterior a PB-19 (sin concepto patronal) o vista del auditor.
 */
function cuotaPatronal() {
  const conceptos = (Array.isArray(planilla.verificacionCSS) ? planilla.verificacionCSS : [])
    .flatMap(v => (v && Array.isArray(v.conceptos) ? v.conceptos : []))
    .filter(c => c && c.concepto === 'cuotaPatronal');
  if (conceptos.length === 0) return null;

  const conTasa = conceptos.find(c => c.tasaPorcentaje !== null && c.tasaPorcentaje !== undefined && Number.isFinite(Number(c.tasaPorcentaje)));
  const contar = estado => conceptos.filter(c => c.estado === estado).length;
  return {
    porcentaje: conTasa ? Number(conTasa.tasaPorcentaje) : null,
    total: conceptos.length,
    ok: contar('OK'),
    anomalias: contar('Anomalía'),
    noVerificables: contar('No verificable'),
    sinDeclarar: conceptos.filter(c => c.declarado === null || c.declarado === undefined).length
  };
}

function porcentajeLegible(n) {
  return n.toLocaleString('es-PA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Período con el que el backend eligió la tasa: el del documento o, en planillas antiguas, `periodo`. */
function periodoDeLaTasa() {
  return planilla.periodoDetectado !== undefined ? planilla.periodoDetectado : planilla.periodo;
}

/**
 * El backend rellena `periodo` con el mes actual cuando un CSV/Excel no trae período. Solo
 * `periodoDetectado: null` lo indica; si la propiedad no existe (planillas antiguas, ficha del
 * auditor) se conserva el comportamiento anterior y se muestra `periodo`.
 */
function periodoNoIndicado() {
  return planilla.periodoDetectado === null || planilla.periodoDetectado === '';
}

function textoPeriodo() {
  if (periodoNoIndicado()) {
    return planilla.periodo ? `Período no indicado en el documento (se asumió ${planilla.periodo})` : 'Período no indicado en el documento';
  }
  return `Período ${planilla.periodo || 'sin indicar'}`;
}

function problemasDePlanilla() {
  return (Array.isArray(planilla.problemasPlanilla) ? planilla.problemasPlanilla : [])
    .filter(p => p && typeof p.mensaje === 'string' && p.mensaje.trim());
}

function tamanoLegible(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toLocaleString('es', { maximumFractionDigits: 1 })} MB`;
  if (n >= 1024) return `${(n / 1024).toLocaleString('es', { maximumFractionDigits: 1 })} KB`;
  return `${n} bytes`;
}

// ============================================================
// RENDER
// ============================================================

/** Chip construido con nodos: el texto del servidor nunca se interpreta como HTML. */
function chip(clase, texto, icono, titulo) {
  const el = document.createElement('span');
  el.className = `chip ${clase}`;
  if (icono) el.appendChild(UI.nodoIcono(icono));
  el.appendChild(document.createTextNode(texto));
  if (titulo) el.title = titulo;
  return el;
}

function chipCuotaPatronal() {
  const cp = cuotaPatronal();
  if (!cp) return null;
  if (cp.porcentaje === null) {
    return chip('plano', 'Cuota patronal no verificable', 'porcentaje',
      'El documento no indica su período: sin él no se sabe qué tasa patronal aplica.');
  }
  const periodo = periodoDeLaTasa();
  return chip('info', `Cuota patronal ${porcentajeLegible(cp.porcentaje)} %`, 'porcentaje',
    periodo ? `Tasa patronal vigente para el período ${periodo}.` : 'Tasa patronal aplicada por VALIA.');
}

function renderizarMeta() {
  $('rev-titulo').textContent = planilla.nombreArchivo;
  document.title = `${planilla.nombreArchivo} · VALIA`;
  const est = ESTADOS[planilla.estado] || { texto: planilla.estado || 'Sin estado', clase: '' };
  const e = totalErrores();
  const a = totalAnomalias();
  const auditor = esAuditor();

  const chips = [
    chip(`estado ${est.clase}`, est.texto),
    chip('plano', (auditor ? planilla.organizacion : window.ValiaDuplicados.nombreEmpresa(planilla.nombreEmpresa)) || 'Organización', 'edificio'),
    auditor && planilla.ruc ? chip('plano', `RUC ${planilla.ruc}`) : null,
    periodoNoIndicado()
      ? chip('warning', textoPeriodo(), null, 'El documento no trae período; VALIA usó el mes de la carga. La cuota patronal no se puede verificar.')
      : chip('plano', textoPeriodo()),
    chip('plano', plural(Number(planilla.totalEmpleados || 0), 'empleado', 'empleados')),
    auditor ? null : chipCuotaPatronal(),
    e > 0 ? chip('warning', plural(e, 'error de datos', 'errores de datos')) : null,
    a > 0 ? chip('warning', plural(a, 'anomalía CSS', 'anomalías CSS')) : null,
    e === 0 && a === 0 ? chip('success', 'Sin errores ni anomalías') : null
  ];
  $('rev-meta').replaceChildren(...chips.filter(Boolean));
}

/**
 * Avisos no bloqueantes de la planilla completa (empresa):
 *  - `problemasPlanilla` del backend (hoy: el período que falta).
 *  - Por qué la cuota patronal quedó "No verificable", si no lo explica ya un problema.
 */
function renderizarAvisosPlanilla() {
  const caja = $('avisos-planilla');
  const avisos = [];
  const problemas = problemasDePlanilla();
  for (const p of problemas) avisos.push({ clase: 'warning', texto: p.mensaje.trim() });

  const cp = cuotaPatronal();
  const yaExplicado = problemas.some(p => p.campo === 'periodo');
  if (cp && cp.noVerificables > 0 && !yaExplicado) {
    if (cp.porcentaje === null) {
      // Puede pasar con un período visible: en CSV/Excel el sistema lo completa, pero la
      // tasa solo se elige con el período que trae el documento (periodoDetectado).
      avisos.push({ clase: '', texto: 'La cuota patronal no se pudo verificar: el documento no indica su período, y VALIA solo elige la tasa patronal con el período que trae el propio documento.' });
    } else if (cp.sinDeclarar > 0) {
      avisos.push({
        clase: '',
        texto: cp.sinDeclarar === cp.total
          ? `La planilla no declara la cuota patronal de los trabajadores. Se calculó con la tasa de ${porcentajeLegible(cp.porcentaje)} %, pero no hay un monto declarado con qué compararla.`
          : `${plural(cp.sinDeclarar, 'trabajador no tiene', 'trabajadores no tienen')} cuota patronal declarada: no se pudo comparar con la tasa de ${porcentajeLegible(cp.porcentaje)} %.`
      });
    }
  }

  caja.replaceChildren(...avisos.map(a => {
    const el = document.createElement('p');
    el.className = `aviso ${a.clase}`.trim();
    el.setAttribute('role', 'note');
    const texto = document.createElement('span');
    texto.textContent = a.texto;
    el.append(UI.nodoIcono(a.clase ? 'alerta' : 'info', 's'), texto);
    return el;
  }));
  caja.hidden = avisos.length === 0;
}

// ============================================================
// FICHA DEL AUDITOR (GET /api/auditoria/planillas/:id)
// Solo lectura y sin empleados: datos de la carga, totales y
// errores por fila/campo/mensaje (el backend no envía el valor).
// ============================================================

function dato(titulo, valor, detalle) {
  const fila = document.createElement('div');
  const dt = document.createElement('dt');
  dt.textContent = titulo;
  const dd = document.createElement('dd');
  dd.textContent = valor === null || valor === undefined || valor === '' ? '—' : String(valor);
  if (detalle) {
    const small = document.createElement('small');
    small.textContent = detalle;
    dd.appendChild(small);
  }
  fila.append(dt, dd);
  return fila;
}

function renderizarFicha() {
  const Integridad = window.ValiaIntegridad;
  const est = ESTADOS[planilla.estado] || { texto: planilla.estado || 'Sin estado' };
  const integridad = Integridad ? Integridad.normalizar(planilla.integridad) : null;
  const numero = v => (v === null || v === undefined ? null : Number(v).toLocaleString('es-PA'));

  $('ficha-datos').replaceChildren(
    dato('Organización', planilla.organizacion),
    dato('RUC', planilla.ruc),
    dato('Período', periodoNoIndicado() ? textoPeriodo() : planilla.periodo),
    dato('Archivo', planilla.nombreArchivo),
    dato('Formato', planilla.formato ? String(planilla.formato).toUpperCase() : null),
    dato('Tamaño', tamanoLegible(planilla.tamanoBytes)),
    dato('Cargada', UI.fechaCompleta(planilla.fechaCarga), UI.haceCuanto(planilla.fechaCarga)),
    dato('Última actualización', UI.fechaCompleta(planilla.fechaActualizacion)),
    dato('Subida por', planilla.subidoPor),
    dato('Estado', est.texto),
    dato('Integridad', Integridad ? Integridad.etiqueta(planilla.integridad) : null,
      integridad && integridad.verificadaEn ? `Verificada el ${UI.fechaCompleta(integridad.verificadaEn)}` : ''),
    dato('Empleados', numero(planilla.totalEmpleados)),
    dato('Registros válidos', numero(planilla.registrosValidos)),
    dato('Registros con error', numero(planilla.registrosConError)),
    dato('Errores de datos', numero(totalErrores())),
    dato('Anomalías de cálculo CSS', numero(totalAnomalias()))
  );
  $('ficha-auditor').hidden = false;

  const errores = (Array.isArray(planilla.errores) ? planilla.errores : [])
    .slice()
    .sort((x, y) => (Number(x.fila) || 0) - (Number(y.fila) || 0));
  const etiquetas = Traza ? Traza.ETIQUETAS_CAMPO : {};
  $('ficha-errores-cuerpo').replaceChildren(...errores.map(err => {
    const tr = document.createElement('tr');
    const celdas = [
      Number.isFinite(Number(err.fila)) && err.fila !== null ? `Fila ${Number(err.fila)}` : '—',
      (err.campo && (etiquetas[err.campo] || err.campo)) || '—',
      err.mensaje || 'Error sin descripción.'
    ];
    for (const valor of celdas) {
      const td = document.createElement('td');
      td.textContent = valor;
      tr.appendChild(td);
    }
    return tr;
  }));
  $('ficha-errores-sub').textContent = errores.length
    ? `${plural(errores.length, 'error registrado', 'errores registrados')} al procesar el archivo.`
    : '';
  $('ficha-errores').hidden = errores.length === 0;
}

function renderizarIntegridad() {
  const panel = $('panel-integridad');
  const el = $('integridad');
  const Integridad = window.ValiaIntegridad;
  const html = Integridad ? Integridad.htmlTarjeta(planilla.integridad) : '';
  if (!html) {
    panel.hidden = true; el.innerHTML = ''; el.removeAttribute('role'); return;
  }
  const clase = Integridad.claseTarjeta(planilla.integridad);
  el.className = `integridad-card ${clase}`;
  el.setAttribute('role', Integridad.rolTarjeta(planilla.integridad));
  el.innerHTML = html;
  panel.classList.toggle('alerta', clase === 'alerta');

  // El icono se reemplaza por el sello de VALIA; el check se dibuja solo la primera vez.
  const icono = el.querySelector('.integridad-icono');
  if (icono) icono.innerHTML = UI.sello(clase, !integridadPintada);
  integridadPintada = true;

  renderizarHuella();
  panel.hidden = false;
}

/** Huella SHA-256: solo para el auditor y solo si la API la entrega (PB-11). */
function renderizarHuella() {
  const caja = $('huella');
  const crudo = planilla.integridad && (planilla.integridad.huella || planilla.integridad.huellaSha256);
  const huella = typeof crudo === 'string' && /^[a-f0-9]{64}$/i.test(crudo.trim()) ? crudo.trim().toLowerCase() : '';
  if (!esAuditor() || !huella) { caja.hidden = true; caja.replaceChildren(); return; }

  const cabecera = document.createElement('div');
  cabecera.className = 'huella-cabecera';
  const rotulo = document.createElement('span');
  rotulo.className = 'rotulo';
  rotulo.textContent = 'Huella SHA-256';
  const copiar = document.createElement('button');
  copiar.type = 'button';
  copiar.className = 'boton-texto';
  copiar.append(UI.nodoIcono('copiar', 's'), document.createTextNode('Copiar'));
  copiar.addEventListener('click', () => UI.copiar(huella, 'Huella SHA-256 copiada.'));
  cabecera.append(rotulo, copiar);

  const codigo = document.createElement('code');
  codigo.textContent = huella.match(/.{1,4}/g).join(' ');
  caja.replaceChildren(cabecera, codigo);
  caja.hidden = false;
}

const MARCAS_RESUMEN = {
  success: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="trazo" d="m5.500 12.500 4.500 4.500L18.500 7.500"/></svg>',
  warning: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 7v6.500"/><path d="M12 17h.01"/></svg>',
  error: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.500 19 6v5.500c0 4.200-2.800 7.200-7 8.500-4.200-1.300-7-4.300-7-8.500V6z"/><path d="M12 8.500v4"/><path d="M12 15.500h.01"/></svg>'
};

function renderizarResumen() {
  const resumenEl = $('resumen');
  const e = totalErrores();
  const a = totalAnomalias();
  const esCompletada = planilla.estado === 'completada';
  const auditor = esAuditor();
  // El detalle del auditor no trae empleados: usa el conteo que calcula el backend.
  const empleadosConErrores = auditor
    ? Number(planilla.registrosConError ?? new Set((planilla.errores || []).map(x => x.fila)).size)
    : planilla.empleados.filter((_, i) => erroresDeEmpleado(i).length > 0).length;

  resumenEl.hidden = false;
  const titulo = document.createElement('strong');
  const detalle = document.createElement('span');
  let tono;

  if (estaAlterada()) {
    tono = 'error';
    titulo.textContent = auditor ? 'Alteración detectada en el archivo original' : 'Acciones bloqueadas por seguridad';
    detalle.textContent = auditor
      ? 'El archivo original no coincide con su huella digital. La organización no puede editar, descargar ni eliminar esta planilla.'
      : 'El archivo original no coincide con su huella digital. No se puede editar ni descargar; vuelve a cargar el archivo original.';
  } else if (planilla.estado === 'rechazada') {
    tono = 'error';
    titulo.textContent = 'Planilla rechazada';
    detalle.textContent = auditor
      ? 'La organización no puede editarla ni descargarla.'
      : 'No se puede editar ni descargar. Corrige el documento y vuelve a cargarlo.';
  } else if (e > 0 || a > 0) {
    tono = 'warning';
    const partes = [];
    if (e > 0) partes.push(`${plural(e, 'error de datos', 'errores de datos')} en ${plural(empleadosConErrores, 'empleado', 'empleados')}`);
    if (a > 0) partes.push(plural(a, 'anomalía de cálculo CSS', 'anomalías de cálculo CSS'));
    titulo.textContent = partes.join(' y ');
    detalle.textContent = auditor
      ? 'La organización aún no ha corregido estos puntos. Hasta resolverlos no se puede generar el Excel SIPE.'
      : modoEdicion
        ? 'Selecciona la celda resaltada para corregirla. Cada cambio se guarda y revalida al instante.'
        : 'Selecciona «Editar planilla» para corregir. Hasta resolverlo no se puede generar el Excel SIPE.';
  } else if (esCompletada) {
    tono = 'success';
    titulo.textContent = 'Planilla completada (solo lectura)';
    detalle.textContent = auditor
      ? 'El Excel SIPE ya fue generado. Los datos ya no se pueden modificar.'
      : 'El Excel SIPE ya fue generado. Puedes volver a descargarlo; los datos ya no se pueden modificar.';
  } else {
    tono = 'success';
    titulo.textContent = auditor ? 'Planilla sin errores' : 'Planilla sin errores · lista para descargar';
    detalle.textContent = auditor
      ? 'No hay errores de datos ni anomalías de cálculo pendientes.'
      : modoEdicion
        ? 'Selecciona cualquier celda para cambiarla. Los cambios se guardan por celda.'
        : 'Descarga el Excel SIPE. Al hacerlo la planilla queda completada y en solo lectura.';
  }

  // Momento de éxito: el check se dibuja una sola vez, justo al quedar en 0 errores.
  const logro = tono === 'success' && problemasPrevios !== null && problemasPrevios > 0;
  problemasPrevios = totalProblemas();

  const marca = document.createElement('div');
  marca.className = 'resumen-marca';
  marca.innerHTML = MARCAS_RESUMEN[tono]; // SVG constante
  const copia = document.createElement('div');
  copia.className = 'resumen-copy';
  copia.append(titulo, detalle);

  resumenEl.className = `resumen ${tono}${logro ? ' logro' : ''}`;
  resumenEl.replaceChildren(marca, copia);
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
    li.textContent = `y ${lista.length - MAX} más (marcadas en la columna «Fila»).`;
    ul.appendChild(li);
  }
  ul.hidden = false;
}

function mostrar(btn, visible) { btn.hidden = !visible; }

function renderizarBotones() {
  const esCompletada = planilla.estado === 'completada';
  const hayProblemas = totalProblemas() > 0;
  const alterada = estaAlterada();
  const btnModo = $('btn-modo');
  const btnMarcar = $('btn-marcar');
  const btnDescargar = $('btn-descargar');

  btnModo.setAttribute('aria-pressed', String(modoEdicion));

  if (alterada || planilla.estado === 'rechazada') {
    modoEdicion = false;
    mostrar(btnModo, false); mostrar(btnMarcar, false); mostrar(btnDescargar, false);
    $('modo-titulo').textContent = alterada ? 'Planilla bloqueada' : 'Planilla rechazada';
    return;
  }

  // El auditor solo consulta: los botones se ocultan también por CSS (data-solo-edicion).
  if (esAuditor()) {
    modoEdicion = false;
    mostrar(btnModo, false); mostrar(btnMarcar, false); mostrar(btnDescargar, false);
    $('modo-titulo').textContent = 'Consulta de auditoría (solo lectura)';
    return;
  }

  if (esCompletada) {
    mostrar(btnModo, false); mostrar(btnMarcar, false); mostrar(btnDescargar, true);
    btnDescargar.disabled = false;
    btnDescargar.textContent = 'Descargar de nuevo';
    $('modo-titulo').textContent = 'Consulta de planilla (solo lectura)';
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
    $('modo-titulo').textContent = 'Editando planilla';
    return;
  }

  mostrar(btnModo, true);
  btnModo.textContent = 'Editar planilla';
  btnModo.disabled = editorActivo || !planilla;
  mostrar(btnMarcar, false);
  mostrar(btnDescargar, !hayProblemas);
  btnDescargar.disabled = hayProblemas;
  $('modo-titulo').textContent = 'Consulta de planilla';
}

// ============================================================
// TABLA
// La tabla se construye una vez. Después de cada cambio solo se
// repintan las celdas cuyo contenido o estado cambió, así se
// conservan el foco y el desplazamiento.
// ============================================================

function puedeEditar() {
  return modoEdicion && planilla.estado !== 'completada' && !estaAlterada() && !esAuditor();
}

function construirTabla() {
  const tabla = $('tabla');
  tabla.replaceChildren();
  const thead = document.createElement('thead');
  const filaHead = document.createElement('tr');
  const thNum = document.createElement('th');
  thNum.scope = 'col';
  thNum.textContent = 'Fila';
  filaHead.appendChild(thNum);

  for (const col of COLUMNAS) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = col.etiqueta;
    if (col.tipo === 'number') th.className = 'num';
    filaHead.appendChild(th);
  }
  thead.appendChild(filaHead);
  tabla.appendChild(thead);

  const tbody = document.createElement('tbody');
  planilla.empleados.forEach((_, i) => {
    const tr = document.createElement('tr');
    tr.dataset.indice = String(i);
    tr.appendChild(document.createElement('td'));
    for (const col of COLUMNAS) {
      const td = document.createElement('td');
      td.dataset.campo = col.campo;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });
  tabla.appendChild(tbody);
  tabla.dataset.filas = String(planilla.empleados.length);
}

function pintarNumeroDeFila(td, indice) {
  const fila = planilla.filas[indice] ?? indice + 1;
  const hayErrores = erroresDeEmpleado(indice).length > 0;
  const anomalia = anomaliaDeFila(fila);
  const firma = `${fila}|${hayErrores}|${anomalia ? (anomalia.mensajes || []).join(' ') : ''}`;
  if (td.dataset.firma === firma) return;
  td.dataset.firma = firma;

  td.className = '';
  td.textContent = fila;
  delete td.dataset.ayuda;
  if (hayErrores) td.classList.add('fila-error');
  if (anomalia) {
    td.classList.add('fila-anomalia');
    td.dataset.ayuda = (anomalia.mensajes || []).join(' ') || 'Anomalía de cálculo CSS';
    const marca = document.createElement('span');
    marca.className = 'marca-anomalia';
    marca.setAttribute('role', 'img');
    marca.setAttribute('aria-label', 'Anomalía de cálculo CSS');
    marca.appendChild(UI.nodoIcono('alerta'));
    td.appendChild(marca);
  }
}

function pintarCelda(td, indice, col, forzar) {
  const emp = planilla.empleados[indice];
  const valor = emp[col.campo];
  const err = errorEnCampo(indice, col.campo);
  const editable = puedeEditar();
  const vacio = valor === null || valor === undefined || valor === '';
  const firma = `${vacio ? '' : valor}|${err ? err.mensaje : ''}|${editable}`;
  if (!forzar && td.dataset.firma === firma) return;
  td.dataset.firma = firma;

  td.className = col.tipo === 'number' ? 'num' : '';
  td.textContent = vacio ? '—' : String(valor);
  td.onclick = null;
  td.onkeydown = null;
  td.removeAttribute('tabindex');
  td.removeAttribute('aria-label');
  delete td.dataset.ayuda;

  if (vacio) td.classList.add('vacia');

  if (err) {
    td.classList.add('celda-error');
    td.dataset.ayuda = err.mensaje;
    td.setAttribute('aria-label', `${vacio ? 'Sin valor' : valor}. Error: ${err.mensaje}`);
  }

  if (editable) {
    td.classList.add('editable');
    td.tabIndex = 0;
    td.onclick = () => abrirEditor(td, indice, col);
    td.onkeydown = e => {
      if (e.target === td && e.key === 'Enter') { e.preventDefault(); abrirEditor(td, indice, col); }
    };
  }
}

function celda(indice, campo) {
  const tr = $('tabla').tBodies[0]?.rows[indice];
  if (!tr) return null;
  return campo ? tr.querySelector(`td[data-campo="${CSS.escape(campo)}"]`) : tr.cells[0];
}

/** Repinta en sitio. Si cambió el número de registros, reconstruye. */
function actualizarTabla() {
  const tabla = $('tabla');
  if (tabla.dataset.filas !== String(planilla.empleados.length)) construirTabla();
  const filas = tabla.tBodies[0].rows;
  for (let i = 0; i < filas.length; i++) {
    pintarNumeroDeFila(filas[i].cells[0], i);
    COLUMNAS.forEach((col, j) => pintarCelda(filas[i].cells[j + 1], i, col));
  }
  tabla.classList.toggle('editando', puedeEditar());
  actualizarNavErrores();
}

// ---------- Navegación entre errores ----------

/** Lista ordenada de puntos por revisar: errores de celda y anomalías de fila. */
function puntosPorRevisar() {
  const puntos = [];
  planilla.empleados.forEach((_, i) => {
    const fila = planilla.filas[i] ?? i + 1;
    for (const col of COLUMNAS) {
      const err = errorEnCampo(i, col.campo);
      if (err) puntos.push({ indice: i, campo: col.campo, fila, etiqueta: col.etiqueta, mensaje: err.mensaje });
    }
    const an = anomaliaDeFila(fila);
    if (an) puntos.push({ indice: i, campo: null, fila, etiqueta: 'Cálculo CSS', mensaje: (an.mensajes || []).join(' ') || 'Anomalía de cálculo CSS' });
  });
  return puntos;
}

function actualizarNavErrores() {
  const puntos = puntosPorRevisar();
  const barra = $('nav-errores');
  document.querySelectorAll('.celda-actual').forEach(c => c.classList.remove('celda-actual'));

  if (puntos.length === 0 || estaAlterada()) { barra.hidden = true; posicionError = -1; return; }
  barra.hidden = false;
  if (posicionError >= puntos.length) posicionError = puntos.length - 1;

  if (posicionError < 0) {
    $('nav-errores-pos').textContent = plural(puntos.length, 'punto por revisar', 'puntos por revisar');
    $('nav-errores-detalle').textContent = 'Usa «Siguiente» para ir a cada uno.';
  } else {
    const p = puntos[posicionError];
    $('nav-errores-pos').textContent = `${posicionError + 1} de ${puntos.length}`;
    $('nav-errores-detalle').textContent = `Fila ${p.fila} · ${p.etiqueta}: ${p.mensaje}`;
    celda(p.indice, p.campo)?.classList.add('celda-actual');
  }
  $('nav-errores-ant').disabled = puntos.length < 2;
}

function irAError(paso) {
  const puntos = puntosPorRevisar();
  if (!puntos.length || editorActivo) return;
  posicionError = posicionError < 0
    ? (paso > 0 ? 0 : puntos.length - 1)
    : (posicionError + paso + puntos.length) % puntos.length;
  actualizarNavErrores();

  const p = puntos[posicionError];
  const td = celda(p.indice, p.campo);
  if (!td) return;
  td.scrollIntoView({ block: 'center', inline: 'center', behavior: UI.reducido() ? 'auto' : 'smooth' });
  if (td.tabIndex === 0) td.focus({ preventScroll: true });
}

$('nav-errores-sig').addEventListener('click', () => irAError(1));
$('nav-errores-ant').addEventListener('click', () => irAError(-1));

// ---------- Burbuja con el mensaje del error (no deforma la celda) ----------

function anclaDeAyuda(objetivo) {
  return objetivo instanceof Element ? objetivo.closest('td[data-ayuda]') : null;
}

$('tabla').addEventListener('mouseover', e => {
  const td = anclaDeAyuda(e.target);
  if (td) UI.mostrarBurbuja(td, td.dataset.ayuda, td.classList.contains('celda-error') ? 'error' : '');
});
$('tabla').addEventListener('mouseout', e => { if (anclaDeAyuda(e.target)) UI.ocultarBurbuja(); });
$('tabla').addEventListener('focusin', e => {
  const td = anclaDeAyuda(e.target);
  if (td && e.target === td) UI.mostrarBurbuja(td, td.dataset.ayuda, td.classList.contains('celda-error') ? 'error' : '');
});
$('tabla').addEventListener('focusout', () => UI.ocultarBurbuja());

// ---------- Sombras de las zonas fijas al desplazar ----------

function vigilarDesplazamiento() {
  const w = $('tabla-wrapper');
  const actualizar = () => {
    w.classList.toggle('scroll-x', w.scrollLeft > 0);
    w.classList.toggle('scroll-y', w.scrollTop > 0);
    UI.ocultarBurbuja();
  };
  w.addEventListener('scroll', actualizar, { passive: true });
}
vigilarDesplazamiento();

// ============================================================
// ACTIVIDAD
// ============================================================

function renderizarTrazabilidad(opciones) {
  const el = $('trazabilidad');
  if (!Traza) { el.hidden = true; return; }
  el.innerHTML = Traza.htmlPanel(eventos, { expandido: trazaExpandida });
  el.hidden = false;

  const items = el.querySelectorAll('.traza-item');

  // Evento nuevo: se resalta un momento (solo después de la primera carga).
  const lista = Traza.preparar(eventos);
  if (idsEventosVistos && lista.length && !idsEventosVistos.has(lista[0].id) && items[0]) {
    items[0].classList.add('nuevo', 'entra');
  }
  idsEventosVistos = new Set(lista.map(ev => ev.id));

  // Al desplegar, solo entran los eventos que antes estaban ocultos.
  if (opciones && opciones.desplegado) {
    UI.escalonar(Array.from(items).slice(Traza.VISIBLES_POR_DEFECTO), 8);
  }
}

function renderizarTodo() {
  renderizarMeta();
  renderizarIntegridad();
  renderizarResumen();
  renderizarBotones();
  if (esAuditor()) {
    // Vista de auditoría: ficha + errores; sin tabla de empleados ni edición.
    $('tabla-tarjeta').hidden = true;
    $('anomalias').hidden = true;
    $('avisos-planilla').hidden = true;
    renderizarFicha();
    return;
  }
  renderizarAvisosPlanilla();
  renderizarAnomalias();
  actualizarTabla();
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
  const data = await pedirJSON(rutaDetalle());
  actualizarPlanilla(data.planilla);
}

async function cargarEventos() {
  try {
    const data = await pedirJSON(rutaEventos());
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
// Abrir el editor es instantáneo (se hace decenas de veces seguidas).
// ============================================================

function abrirEditor(td, indice, col) {
  if (!puedeEditar() || editorActivo || td.querySelector('input, select')) return;
  editorActivo = true;
  renderizarBotones();
  UI.ocultarBurbuja();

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
  control.setAttribute('aria-label', `${col.etiqueta}, fila ${planilla.filas[indice] ?? indice + 1}`);

  td.replaceChildren(control);
  td.classList.add('editando');
  delete td.dataset.firma;
  control.focus();
  if (control.select) control.select();

  let guardando = false;

  const restaurar = enfocar => {
    editorActivo = false;
    renderizarBotones();
    pintarCelda(td, indice, col, true);
    if (enfocar && td.tabIndex === 0) td.focus({ preventScroll: true });
  };

  const cancelar = () => {
    if (guardando) return;
    guardando = true;
    restaurar(true);
  };

  const guardar = async porTeclado => {
    if (guardando) return;
    const nuevoValor = control.value;
    const actualStr = valorActual === null || valorActual === undefined ? '' : String(valorActual);

    if (String(nuevoValor) === actualStr) {
      guardando = true; restaurar(porTeclado); return;
    }

    guardando = true;
    control.disabled = true;
    try {
      const data = await pedirJSON(`/api/planillas/${encodeURIComponent(planillaId)}/empleados/${indice}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campo: col.campo, valor: nuevoValor })
      });
      actualizarPlanilla(data.planilla);
      editorActivo = false;

      // Solo cambian las partes afectadas; la tabla no se reconstruye.
      renderizarMeta();
      renderizarIntegridad();
      renderizarResumen();
      renderizarAvisosPlanilla();
      renderizarAnomalias();
      renderizarBotones();
      pintarCelda(td, indice, col, true);
      actualizarTabla();

      UI.animarClase(td, 'celda-guardada');
      if (porTeclado && td.tabIndex === 0) td.focus({ preventScroll: true });
      cargarEventos();
    } catch (err) {
      restaurar(porTeclado);
      await manejarError(err);
    } finally {
      editorActivo = false;
      renderizarBotones();
    }
  };

  control.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); guardar(true); }
    if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
  });

  control.addEventListener('blur', () => {
    setTimeout(() => {
      if (guardando) return;
      if (td.contains(control)) guardar(false);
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
  if (editorActivo || !planilla || planilla.estado === 'completada' || estaAlterada() || esAuditor()) return;
  modoEdicion = !modoEdicion;
  renderizarResumen();
  renderizarBotones();
  actualizarTabla();
});

function ocupado(btn, texto) {
  btn.disabled = true;
  btn.replaceChildren();
  const giro = document.createElement('span');
  giro.className = 'giro';
  giro.setAttribute('aria-hidden', 'true');
  btn.append(giro, document.createTextNode(texto));
}

$('btn-marcar').addEventListener('click', async () => {
  const btn = $('btn-marcar');
  ocupado(btn, 'Validando…');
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
  ocupado(btn, 'Generando…');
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
  renderizarTrazabilidad({ desplegado: trazaExpandida });
  const btn = $('trazabilidad').querySelector('[data-traza-toggle]');
  if (btn) btn.focus();
});

function mostrarError(mensaje) {
  $('loading').hidden = true;
  $('error').hidden = false;
  $('error-texto').textContent = mensaje;
}

async function cargar() {
  if (!planillaId) {
    mostrarError('Falta el identificador de la planilla. Vuelve al historial y ábrela desde allí.');
    return;
  }

  // Continuidad con el historial: el nombre del archivo ya se conoce antes de pedir los datos.
  try {
    const previo = sessionStorage.getItem(`valia:titulo:${planillaId}`);
    if (previo) {
      $('rev-titulo').textContent = previo;
      $('content').hidden = false;
      $('resumen').hidden = true;
      document.querySelector('.rev-rejilla').hidden = true;
      $('loading').querySelector('.rev-carga-titulo').hidden = true;
    }
  } catch { /* sin almacenamiento */ }

  // La ruta depende del rol: se espera a conocerlo antes de pedir nada.
  const usuario = await window.ValiaAuth.listo;
  if (!usuario) {
    // Sin sesión auth.js redirige (401). Si /me falló por otra causa (red, 5xx) no se deja la
    // pantalla de carga infinita: se explica y se permite reintentar.
    mostrarError('No pudimos confirmar tu sesión. Recarga la página o vuelve a iniciar sesión.');
    return;
  }

  try {
    await recargarPlanilla();
    $('loading').hidden = true;
    $('content').hidden = false;
    document.querySelector('.rev-rejilla').hidden = false;
    if (!esAuditor()) construirTabla();
    renderizarTodo();
    cargarEventos();
  } catch (err) {
    $('content').hidden = true;
    mostrarError(Mensajes.desdeExcepcion(err));
  }
}

cargar();
