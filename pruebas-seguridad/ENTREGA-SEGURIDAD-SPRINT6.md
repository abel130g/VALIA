# Entrega de Wanytchy Joseph - Sprint 6

## Guion de presentación (aproximadamente 55 segundos)

En Seguridad revisé el incremento integrado del Sprint 6, especialmente los nuevos accesos a la trazabilidad. La matriz automatizada terminó con 51 de 51 casos aprobados y la regresión del proyecto con 59 de 59. Comprobé que otra organización no puede consultar, editar, descargar ni eliminar una planilla ajena. También corregí la validación de entradas: ahora los payloads se rechazan con 400 antes de guardarse, conservando nombres con tildes y Ñ. La migración 008 restringe la modificación y el borrado directo de la bitácora. Además, la auditoría de dependencias quedó sin avisos. Las capturas de Burp muestran el acceso cruzado bloqueado y el payload rechazado. Como riesgo residual, queda acordar la conservación de eventos cuando se elimina una planilla.

Antes del Review, añadir el estado real del MR/pipeline y confirmar los resultados sobre la versión final integrada. No afirmar que ya se hizo merge si sigue pendiente.

## Daily

- Hice: validación de accesos, rechazo temprano de payloads, errores seguros, permisos de bitácora, auditoría y evidencia Burp.
- Sigue: revisión del MR y validación después del merge; coordinación de conservación histórica y rotación de Gemini.
- Problemas resueltos: entradas provocaban 500, payloads se guardaban antes de validarse y el runtime tenía permisos directos de borrado de eventos.
- Pendiente: la cascada de borrado elimina eventos; no se presenta como inmutabilidad histórica total.

## Historias y MVP

- HU-06: rechazo temprano y compatibilidad con nombres legítimos.
- HU-08: alteración de un byte detectada, bloqueo 409 y restauración.
- PB-08: acceso por organización, actor de los eventos y restricción de operaciones SQL directas.
- El MVP conserva el flujo actual; VALIA no sustituye SIPE.

## Triple restricción y métricas

- Alcance: cerrar controles del MVP, sin agregar módulos.
- Tiempo: el plan no asigna horas individuales. Registrar únicamente horas realmente trabajadas por Wanytchy; no inferirlas de herramientas o mensajes.
- Costo: presupuesto/factura en Neuronix pendientes de criterio del equipo/profesora; no calcular un importe todavía.
- QA: distinguir 59 pruebas de regresión de la matriz de 51 casos de seguridad. Esta matriz combina repetición y ampliación; no atribuir todos sus casos como nuevos.

## Evidencias para mostrar

1. Consola con 51/51 y limpieza OK; build y regresión 59/59.
2. Auditoría de dependencias con cero avisos y versiones instaladas.
3. Burp: dueño 200 frente a otra organización 404 para el mismo UUID.
4. Burp: PATCH con script rechazado con 400.
5. MR y pipeline de esta rama cuando estén disponibles.

## Mensaje para el grupo

Terminé mi implementación de Seguridad del Sprint 6 sobre main. La validación local dio build OK, 59/59 de regresión y 51/51 de seguridad. Corregí el rechazo temprano de entradas, errores 500 y los permisos directos de la bitácora con la migración 008. Actualicé las dependencias señaladas y npm audit quedó en 0. Ya están las capturas reales de Burp: dueño 200, acceso cruzado 404 y payload rechazado 400. El informe explica la cobertura y los riesgos residuales: la cascada sigue eliminando eventos al borrar planillas y falta confirmar la rotación de Gemini. El cambio de CI separa migración administrativa de runtime restringido; revisar el MR/pipeline antes del merge y repetir sobre main al integrar.

Añadir al enviar el enlace real del MR y su estado de pipeline. Este archivo es un borrador para que Wanytchy lo envíe; el agente no mandó mensajes al grupo.

## Enlaces verificados de entrega

- MR !11: https://gitlab.com/valia-team/VALIA/-/merge_requests/11 (hacia main; pendiente de revisión/merge).
- Pipeline del código cc13857: https://gitlab.com/valia-team/VALIA/-/pipelines/2994273149 (success: build, 59/59 de regresión y 51/51 de seguridad).

Mensaje listo para enviar: «Equipo, mi parte de Seguridad está en el MR !11: https://gitlab.com/valia-team/VALIA/-/merge_requests/11. Pipeline en verde con 59/59 de regresión y 51/51 de seguridad. Incluye rechazo temprano, corrección de errores, migración 008 y ejecución con runtime restringido en CI. Ya tengo informe, guion y capturas reales de Burp. Queda su revisión/merge y acordar retención de eventos por cascada; la rotación de Gemini sigue pendiente de confirmar.»
