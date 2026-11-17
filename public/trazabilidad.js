/**
 * VALIA · Trazabilidad de la planilla (PB-08, Sprint 6 · Elbis, PO + Frontend)
 *
 * Consume GET /api/planillas/:id/eventos (backend de Miriam) y lo presenta como
 * una línea de tiempo: QUÉ pasó → QUIÉN lo hizo → CUÁNDO → sobre QUÉ planilla.
 *
 * Decisiones de UX (criterios CA-S6-03 y CA-S6-04):
 *  - Se traduce cada tipo_evento técnico a un texto que entiende el empleador.
 *  - No se muestran valores corregidos (cédulas, NSS, montos) ni huellas SHA-256:
 *    basta con saber "fila 4 · NSS". Los datos sensibles se quedan en el backend.
 *  - CAMBIO_ESTADO no se muestra: el estado actual ya aparece en la cabecera y el
 *    evento llega sin nombres de estado (solo IDs).
 *  - Eventos duplicados que llegan casi al mismo tiempo (p. ej. PLANILLA_CARGADA
 *    registrado por el repositorio y por el endpoint) se muestran una sola vez.
 *  - Por defecto se ve un resumen (última acción) y la lista se despliega a pedido.
 *
 * Sprint 7 (PB-12): se agregan los eventos de eliminación y de descarga
 * (incluida la de la carga inicial). El backend conserva los eventos de una
 * planilla borrada (migración 009) y registra el propio borrado
 * (PLANILLA_ELIMINADA). Un tipo desconocido se sigue mostrando como
 * "Actividad registrada", nunca rompe la vista.
 *
 * Forma de los eventos: este módulo es el ÚNICO sitio que la interpreta.
 *  - Empresa, GET /api/planillas/:id/eventos: id, tipo_evento, descripcion,
 *    fecha_evento, tipo_actor, metadata, usuario_nombres, usuario_apellidos.
 *  - Auditor, GET /api/auditoria/planillas/:id/eventos y /api/auditoria/eventos:
 *    lo mismo más planilla_id, planilla_existe, organizacion_id, organizacion,
 *    rol_snapshot, ip, user_agent, estado_anterior, estado_nuevo.
 * Ambas llegan en snake_case; por robustez también se acepta camelCase.
 * Nunca se muestran ip, user_agent ni prefijos de huella que traiga metadata.
 *
 * Módulo puro + exportable a Node para pruebas (src/tests/frontendS6.test.ts y frontendS7.test.ts).
 */
(function (global) {
  'use strict';

  const ETIQUETAS_CAMPO = {
    tipoDocumento: 'Tipo de documento', numeroDocumento: 'Número de documento',
    numeroSeguroSocial: 'Número de Seguro Social', nombre: 'Nombre', apellido: 'Apellido',
    sueldo: 'Sueldo', horasExtras: 'Horas extras', impuestoSobreRenta: 'ISR',
    decimoTercerMes: 'Décimo tercer mes', vacaciones: 'Vacaciones', comisiones: 'Comisiones',
    bonificaciones: 'Bonificaciones', combustible: 'Combustible', dieta: 'Dieta',
    salarioEnEspecie: 'Salario en especie', viaticos: 'Viáticos',
    gastoRepresentacion: 'Gasto de representación',
    impuestoSobreRentaGastoRepresentacion: 'ISR gasto de representación',
    decimoTercerMesGastoRepresentacion: '13° mes gasto de representación',
    primasProduccion: 'Primas de producción', dividendo: 'Dividendo',
    participacionBeneficioIngresos: 'Participación en beneficios',
    gratificacionAguinaldo: 'Aguinaldo', preaviso: 'Preaviso', indemnizacion: 'Indemnización'
  };

  function esCargaInicial(m) {
    return !!m && (m.cargaInicial === true || String(m.origen || '').toUpperCase() === 'CARGA_INICIAL');
  }

  /** tono: carga | edicion | ok | descarga | alerta | borrado | info */
  const CATALOGO = {
    PLANILLA_CARGADA: { titulo: 'Planilla cargada', tono: 'carga',
      detalle: () => 'Se recibió el archivo y se registró su huella de integridad.' },
    PLANILLA_REEMPLAZADA: { titulo: 'Nueva versión cargada', tono: 'carga',
      detalle: () => 'Esta versión reemplazó a una anterior del mismo archivo que aún no estaba completada.' },
    CAMPO_CORREGIDO: { titulo: 'Dato corregido', tono: 'edicion',
      detalle: m => {
        const partes = [];
        if (m && Number.isFinite(Number(m.fila))) partes.push(`Fila ${Number(m.fila)}`);
        if (m && typeof m.campo === 'string') partes.push(ETIQUETAS_CAMPO[m.campo] || 'Campo del registro');
        return partes.length ? partes.join(' · ') : 'Se actualizó un campo del registro.';
      } },
    PLANILLA_CORREGIDA: { titulo: 'Planilla revalidada', tono: 'ok',
      detalle: () => 'Se revalidó completa: sin errores ni anomalías de cálculo pendientes.' },
    ARCHIVO_DESCARGADO: { titulo: 'Excel SIPE descargado', tono: 'descarga',
      detalle: m => esCargaInicial(m)
        ? 'Se generó el Excel SIPE en la misma carga: la planilla llegó sin errores.'
        : 'Se generó el archivo final para SIPE. La planilla queda en solo lectura.' },
    ARCHIVO_ORIGINAL_DESCARGADO: { titulo: 'Archivo original descargado', tono: 'descarga',
      detalle: () => 'Se descargó el archivo tal como se recibió en la carga inicial.' },
    PLANILLA_ELIMINADA: { titulo: 'Planilla eliminada', tono: 'borrado',
      detalle: m => String(m && m.motivo || '').toLowerCase() === 'reemplazo'
        ? 'Se eliminó la planilla al cargar una nueva versión del mismo archivo. Su actividad anterior se conserva en la bitácora.'
        : 'Se eliminó la planilla. Su actividad anterior se conserva en la bitácora.' },
    INTEGRIDAD_VERIFICADA: { titulo: 'Integridad verificada', tono: 'ok',
      detalle: () => 'El archivo original coincide con su huella digital.' },
    INTEGRIDAD_ALTERADA: { titulo: 'Alteración detectada', tono: 'alerta',
      detalle: () => 'El archivo original no coincide con su huella. Las acciones quedan bloqueadas.' }
  };

  const OCULTOS = new Set(['CAMBIO_ESTADO']);
  const VENTANA_DUPLICADO_MS = 10000;
  const VISIBLES_POR_DEFECTO = 3;

  function escapar(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function leerMetadata(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch { return {}; }
  }

  const ETIQUETAS_ROL = {
    ELABORADOR_EMPRESA: 'Elaborador de planillas',
    ADMIN_EMPRESA: 'Administrador de empresa',
    OPERADOR_CSS: 'Operador CSS',
    AUDITOR_CSS: 'Auditor CSS',
    ADMIN_SEGURIDAD_CSS: 'Administrador de seguridad CSS'
  };

  /** Lee un campo en snake_case o, si no está, en camelCase. */
  function leer(ev, snake, camel) {
    return ev[snake] !== undefined ? ev[snake] : ev[camel];
  }

  function texto(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  function actorDe(ev) {
    const nombre = [leer(ev, 'usuario_nombres', 'usuarioNombres'), leer(ev, 'usuario_apellidos', 'usuarioApellidos')]
      .filter(Boolean).join(' ').trim();
    if (nombre) return nombre;
    return String(leer(ev, 'tipo_actor', 'tipoActor') || '').toUpperCase() === 'USUARIO' ? 'Usuario de la organización' : 'Sistema VALIA';
  }

  /** rol_snapshot llega como "ELABORADOR_EMPRESA" o "A,B" (roles de la sesión). '' si no viene. */
  function rolDe(ev) {
    return texto(leer(ev, 'rol_snapshot', 'rolSnapshot'))
      .split(',').map(r => r.trim()).filter(Boolean)
      .map(r => ETIQUETAS_ROL[r.toUpperCase()] || r)
      .join(', ');
  }

  /** Convierte un evento de la API en un objeto listo para pintar. null = no se muestra. */
  function normalizar(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const tipo = String(leer(ev, 'tipo_evento', 'tipoEvento') || '').toUpperCase();
    if (!tipo || OCULTOS.has(tipo)) return null;
    const fecha = new Date(leer(ev, 'fecha_evento', 'fechaEvento'));
    if (Number.isNaN(fecha.getTime())) return null;
    const meta = leerMetadata(ev.metadata);
    const def = CATALOGO[tipo];
    const conUsuario = !!(leer(ev, 'usuario_nombres', 'usuarioNombres') || leer(ev, 'usuario_apellidos', 'usuarioApellidos'));
    const existe = leer(ev, 'planilla_existe', 'planillaExiste');
    const planillaId = leer(ev, 'planilla_id', 'planillaId');
    return {
      id: String(ev.id ?? ''),
      tipo,
      titulo: def ? def.titulo : 'Actividad registrada',
      detalle: def ? def.detalle(meta) : 'Se registró una acción sobre la planilla.',
      tono: def ? def.tono : 'info',
      actor: actorDe(ev),
      rol: rolDe(ev),
      esSistema: !conUsuario && String(leer(ev, 'tipo_actor', 'tipoActor') || '').toUpperCase() !== 'USUARIO',
      fecha: fecha.toISOString(),
      clave: tipo === 'CAMPO_CORREGIDO' ? `${tipo}|${meta.fila}|${meta.campo}` : tipo,
      // Solo en la forma del auditor; en la de empresa quedan vacíos.
      planillaId: planillaId ? String(planillaId) : '',
      // true / false según el backend; null si la respuesta no lo dice (ruta de empresa).
      planillaExiste: existe === true || existe === false ? existe : null,
      organizacion: texto(ev.organizacion),
      organizacionId: texto(leer(ev, 'organizacion_id', 'organizacionId')),
      // El nombre del archivo viaja en metadata de PLANILLA_CARGADA, _REEMPLAZADA y _ELIMINADA.
      archivo: texto(meta.nombreArchivo) || texto(leer(ev, 'nombre_archivo', 'nombreArchivo'))
    };
  }

  /**
   * Normaliza, quita duplicados cercanos y ordena del más reciente al más antiguo.
   * Si hay duplicado, se conserva el que tiene un usuario identificado.
   */
  function preparar(eventos) {
    const lista = (Array.isArray(eventos) ? eventos : [])
      .map(normalizar).filter(Boolean)
      .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

    const salida = [];
    for (const ev of lista) {
      // No basta con mirar el anterior: entre dos duplicados puede colarse otro
      // evento del mismo instante (p. ej. INTEGRIDAD_VERIFICADA entre dos PLANILLA_CARGADA).
      const i = salida.findIndex(prev => prev.clave === ev.clave &&
        Math.abs(new Date(prev.fecha) - new Date(ev.fecha)) <= VENTANA_DUPLICADO_MS);
      if (i !== -1) {
        if (salida[i].esSistema && !ev.esSistema) salida[i] = ev;
        continue;
      }
      salida.push(ev);
    }
    return salida;
  }

  function fechaLegible(iso) {
    const d = new Date(iso);
    return d.toLocaleString('es-PA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function haceCuanto(iso, ahora) {
    const seg = Math.round(((ahora ?? Date.now()) - new Date(iso).getTime()) / 1000);
    if (seg < 60) return 'hace un momento';
    const min = Math.round(seg / 60);
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    if (d < 30) return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
    return fechaLegible(iso);
  }

  /** Conteo por categoría para el resumen ("3 correcciones · 1 descarga"). */
  function resumenConteos(lista) {
    const c = { correcciones: 0, descargas: 0, alertas: 0 };
    for (const ev of lista) {
      if (ev.tipo === 'CAMPO_CORREGIDO') c.correcciones++;
      else if (ev.tono === 'descarga') c.descargas++;
      else if (ev.tono === 'alerta') c.alertas++;
    }
    const partes = [];
    if (c.correcciones) partes.push(`${c.correcciones} ${c.correcciones === 1 ? 'corrección' : 'correcciones'}`);
    if (c.descargas) partes.push(`${c.descargas} ${c.descargas === 1 ? 'descarga' : 'descargas'}`);
    if (c.alertas) partes.push(`${c.alertas} ${c.alertas === 1 ? 'alerta' : 'alertas'}`);
    return partes.join(' · ');
  }

  function icono(tono) {
    const p = {
      carga: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 20h16"/>',
      edicion: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
      ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
      descarga: '<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/>',
      alerta: '<path d="M12 8v5"/><path d="M12 16.5h.01"/><path d="M10.3 3.9L2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
      borrado: '<path d="M4 6.5h16"/><path d="M9 6.5v-2h6v2"/><path d="M6 6.5l.9 12.6a1.5 1.5 0 0 0 1.5 1.4h7.2a1.5 1.5 0 0 0 1.5-1.4L18 6.5"/>',
      info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><path d="M12 8h.01"/>'
    }[tono] || '';
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
  }

  function htmlItem(ev, ahora) {
    return `
      <li class="traza-item tono-${escapar(ev.tono)}">
        <span class="traza-punto" aria-hidden="true">${icono(ev.tono)}</span>
        <div class="traza-texto">
          <div class="traza-linea1">
            <strong>${escapar(ev.titulo)}</strong>
            <time datetime="${escapar(ev.fecha)}" title="${escapar(fechaLegible(ev.fecha))}">${escapar(haceCuanto(ev.fecha, ahora))}</time>
          </div>
          <p>${escapar(ev.detalle)}</p>
          <span class="traza-actor">${ev.esSistema ? 'Automático · ' : 'Por '}${escapar(ev.actor)}${ev.rol ? ` · ${escapar(ev.rol)}` : ''}</span>
        </div>
      </li>`;
  }

  /**
   * HTML de la tarjeta completa.
   * @param {Array}   eventos   Respuesta cruda de la API (data.eventos).
   * @param {object}  opciones  { expandido: boolean, ahora?: number }
   */
  function htmlPanel(eventos, opciones) {
    const op = opciones || {};
    const lista = preparar(eventos);
    if (lista.length === 0) {
      return `
        <div class="traza-cabecera">
          <div><h2>Actividad de la planilla</h2>
          <p class="traza-sub">Aún no hay acciones registradas para esta planilla.</p></div>
        </div>`;
    }
    const ultimo = lista[0];
    const conteos = resumenConteos(lista);
    const visibles = op.expandido ? lista : lista.slice(0, VISIBLES_POR_DEFECTO);
    const restantes = lista.length - visibles.length;

    return `
      <div class="traza-cabecera">
        <div>
          <h2>Actividad de la planilla</h2>
          <p class="traza-sub">Última acción: <strong>${escapar(ultimo.titulo)}</strong> · ${escapar(haceCuanto(ultimo.fecha, op.ahora))} · ${escapar(ultimo.actor)}</p>
        </div>
        <span class="traza-total">${lista.length} ${lista.length === 1 ? 'evento' : 'eventos'}${conteos ? ` · ${escapar(conteos)}` : ''}</span>
      </div>
      <ol class="traza-lista">${visibles.map(ev => htmlItem(ev, op.ahora)).join('')}</ol>
      ${restantes > 0 || op.expandido && lista.length > VISIBLES_POR_DEFECTO
        ? `<button type="button" class="traza-toggle" data-traza-toggle aria-expanded="${op.expandido ? 'true' : 'false'}">${op.expandido ? 'Ver menos' : `Ver toda la actividad (${restantes} más)`}</button>`
        : ''}`;
  }

  const api = { preparar, normalizar, htmlPanel, resumenConteos, haceCuanto, fechaLegible, icono, CATALOGO, ETIQUETAS_CAMPO, ETIQUETAS_ROL, VISIBLES_POR_DEFECTO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ValiaTrazabilidad = api;
})(typeof window !== 'undefined' ? window : globalThis);
