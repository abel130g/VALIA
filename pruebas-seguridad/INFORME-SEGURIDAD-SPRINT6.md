# VALIA - Seguridad Sprint 6 (informe en curso)

Responsable: Wanytchy Joseph. Rama: `seguridad/sprint6-pruebas`.

## Alcance y resultados observados

- Regresión inicial recibida: 55/56. Se había sustituido el archivo de pruebas del normalizador por una copia de trazabilidad; ambas generaban el mismo correo mediante `Date.now()`.
- Se recuperaron cuatro pruebas del normalizador (con NSS acorde a la regla actual), se retiró la copia y se usó UUID para el correo de trazabilidad. La limpieza de fixtures corre en `finally` y el pool se cierra al terminar.
- Build y regresión después de la corrección de entradas: build OK, 59/59 aprobadas.
- Primera matriz HTTP de acceso y trazabilidad: 23/23 aprobadas en puerto 3000.
- Matriz ampliada antes de corregir entradas: 28/41 aprobadas en puerto 3000.
- Matriz ampliada después de corregir entradas: 40/41 aprobadas en servidor temporal puerto 3001. Repetida en puerto 3000: 40/41; ver resultados guardados.
- El resultado fallido restante corresponde a permisos SQL de la bitácora; no debe presentarse como suite completamente aprobada.

Los resultados detallados de la última ejecución y su fecha UTC real están en `resultados-sprint6.json` y `resultados-sprint6.md`. Cada ejecución reemplaza esos archivos. Los datos de prueba y sus sesiones se retiran al finalizar. Las capturas tomadas por el integrante son evidencia separada.

## Hallazgos y correcciones

### Rechazo tardío de entradas inválidas en PATCH

El endpoint guardaba nombres con scripts, fórmulas, texto SQL o montos inválidos y los marcaba como errores de validación posteriormente. Esto no demuestra ejecución de SQL o XSS. Se exige ahora rechazo HTTP 400 antes de persistir y antes de registrar CAMPO_CORREGIDO. Se reutiliza el validador de negocio sobre un candidato sin modificar el empleado original y se revisa el campo editado.

### Errores 500 por longitud y carácter nulo

Un nombre de 256 caracteres y otro con NUL provocaron HTTP 500. Se agregaron límites de entrada, rechazo de caracteres de control y límite conjunto de nombre/apellido acorde a la columna `nombre_completo VARCHAR(255)`. Los casos ahora responden 400 sin cambios ni evento de corrección.

Las pruebas positivas conservan exactamente `JOSÉ ÑÁÑEZ`, `O'NEILL` y `PÉREZ-GÓMEZ`. Para el número de documento se permite un conjunto acotado de caracteres también cuando el tipo es pasaporte.

### Protección parcial de bitácora después de migración 007 (corregida localmente con 008; conservación histórica pendiente)

`valia_app` tiene UPDATE, DELETE y TRUNCATE sobre `valia.eventos_planilla` y es propietario de la tabla local. El caso D-01 falla hasta corregir los permisos. Después de incorporar main y aplicar 007, D-02 comprueba que UPDATE de una fila se bloquea por trigger (P0001); D-03 y D-04 confirman que DELETE y TRUNCATE se permiten. Las operaciones se revirtieron usando SAVEPOINT/ROLLBACK; no se perdieron eventos. La API no ofrece escritura directa de eventos (POST/PATCH/DELETE devuelven 404), pero esto no protege contra modificación directa con las credenciales de BD.

Coordinar con Miriam/Diego una migración de permisos sin datos, con un propietario administrativo separado del rol runtime. Revisar también el borrado en cascada de eventos al eliminar/reemplazar planillas: quitar permisos directos de DELETE no resuelve por sí solo la conservación histórica. No se importó el SQL completo compartido, que contiene datos y sesiones.

## Límites de esta matriz

Fixtures sintéticos creados directamente en la BD local; no se valida la carga/extracción de CSV/XLSX/PDF ni la creación de eventos de carga por la aplicación. Se cubren acceso HTTP, aislamiento entre organizaciones, sesión ausente/manipulada, parámetros, ausencia de escritura HTTP de eventos, entradas de edición, permisos y operaciones efectivas SQL, detección de un byte alterado, bloqueo 409 de descarga/edición/revalidación, registro de alteración y restauración.

No confundir las 59 pruebas de regresión con 59 pruebas nuevas de seguridad. No declarar repetidos los 40 casos de Sprint 5 hasta ejecutarlos sobre la versión final; incluyen integridad y archivos de ataque que esta matriz aún no cubre.

## Pendientes

- Migración de permisos y revisión de conservación de eventos con Miriam/Diego. Propuesta concreta sin datos en `propuesta-permisos-bitacora.sql`, todavía NO aplicada. Transfiere propiedad de esquema/bitácora al administrador ejecutor, concede SELECT/INSERT al runtime y comprueba permisos efectivos; no modifica la política de borrado en cascada.
- Dependencias revisadas: `proxy-addr` ya estaba en 2.0.8 en HEAD e instalación; no se aplicó el stash antiguo, que sigue preservado. Se actualizaron `body-parser` 2.3.0 -> 2.4.0 y `multer` 2.4.0 -> 2.5.0 mediante `npm update body-parser multer`, dentro de los rangos compatibles. `npm audit`: 0 vulnerabilidades después del cambio (antes: 2 altas). Build OK y 59/59 tras la actualización. Esto expresa el alcance de npm audit, no ausencia total de vulnerabilidades.
- Repetición de integridad y regresión de seguridad S5, roles, flujo final y evidencias Burp reales.
- Confirmación externa de rotación de Gemini; no verificada por este informe.
- Coordinación de CI con Diego y validación después de integrar el MR.

## Reproducción

```powershell
npm run build
npm test
# En otra terminal, con el servidor reiniciado ejecutando npm run dev:
node pruebas-seguridad/pruebas-sprint6.mjs
```

No hacer push de `.env`, `storage/` ni objetos de ataque. Todavía no hay MR de Sprint 6 de Seguridad ni cierre final.

## Fuentes de dependencias

- body-parser: https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828 (afecta <2.4.0 en la rama 2.x; el parser JSON global usa las opciones por defecto).
- multer: https://github.com/expressjs/multer/security/advisories/GHSA-q7qp-rjg7-q26m (afecta <2.5.0 con filtro asíncrono; VALIA usa filtro síncrono, condición vulnerable no identificada en este código). Se actualizó preventivamente.
- Evidencia de auditoría instalada: `audit-sprint6.json`.

## Validación tras incorporar main

Se incorporó `origin/main` en commit local `4599c96`, conservando las correcciones de seguridad. El conflicto de fixture NSS se resolvió manteniendo las pruebas y la regla de negocio de main. La restauración del normalizador ya está integrada por el equipo y no es una diferencia final de esta rama contra main.

Se creó un respaldo privado de la BD fuera del repositorio y se aplicó la versión de `database/007_trazabilidad.sql` integrada en main, que incluye correcciones adicionales de nombres de FK frente al archivo compartido. No se importó `valia_db_completo.sql`.

Resultado posterior: build OK, regresión 59/59, seguridad 48/51 con limpieza OK, ejecutada sobre compilación actual en puerto temporal 3001. Fallan exclusivamente D-01 (permisos), D-03 (DELETE directo permitido) y D-04 (TRUNCATE permitido). D-02 demuestra que el trigger sí bloquea UPDATE. Las siete pruebas I-01 a I-07 pasan. No presentar 48/51 como cierre aprobado.

La configuración CI recibida de main ahora levanta PostgreSQL 18 y aplica 001, 002, 006 y 007. La base local usa PostgreSQL 16. Ese pipeline ejecuta npm test y db:test; todavía no ejecuta pruebas-sprint6.mjs. No se verificó el estado remoto del pipeline ni se atribuye al agente la implementación de CI.

Siguiente coordinación: incorporar restricción de privilegios con rol runtime separado del propietario/administrador y definir conservación histórica. El servicio de CI usa `POSTGRES_USER=valia_app` como rol inicial de la imagen PostgreSQL: debe revisarse al integrar pruebas de privilegios, porque ese rol de arranque tiene capacidades administrativas y no representa un runtime restringido.

## Preparación inicial de 008 (estado histórico previo a su aplicación)

Se agregó `database/008_seguridad_bitacora.sql` y el asistente local `pruebas-seguridad/aplicar-permisos-sprint6.ps1`. El asistente pide la clave de postgres sin mostrarla, hace un respaldo privado excluido de Git y ejecuta 008 con transacción. En ese momento todavía no se había ejecutado; el resultado posterior aparece abajo. La nueva migración transfiere esquema, tabla y función del trigger al administrador y restringe al runtime a SELECT/INSERT de eventos. No modifica 007 ni la política de cascada. La sintaxis del asistente PowerShell fue comprobada. La propuesta previa queda como referencia; 008 es la implementación preparada para revisión.

## Estado actual después de 008

Ejecución real registrada en UTC: 2026-10-27T03:21:30.799Z. Se comprobó la credencial administrativa de desarrollo ya utilizada por el script local, sin resetear claves ni cambiar autenticación. Se generó un respaldo privado excluido de Git y se aplicó `database/008_seguridad_bitacora.sql` como administrador. No se guardaron contraseñas nuevas en código ni se exportaron secretos a las evidencias.

- Seguridad: **51/51 PASSED**, limpieza OK, contra puerto 3000.
- Build: OK después del cambio de permisos.
- Regresión: **59/59** después del cambio de permisos.
- D-01: UPDATE/DELETE/TRUNCATE de eventos sin permiso para valia_app.
- D-02 a D-04: operaciones directas bloqueadas con código PostgreSQL 42501.
- SELECT/INSERT de eventos y limpieza por borrado de la planilla sintética siguen funcionando.

El estado anterior 48/51 corresponde a 007 y se conserva arriba como historial del hallazgo; no es el resultado actual. Esta validación no significa inmutabilidad total: el borrado de planillas conserva la cascada y el runtime local sigue siendo propietario de la base y otras tablas. Separación completa del rol runtime y conservación histórica quedan como riesgos residuales.

Pendiente de entrega: capturas Burp reales, revisar/integrar el MR, repetir validación sobre la rama final y adaptar CI para que las migraciones corran como administrador y la aplicación/pruebas de permisos usen un rol restringido. No ejecutar 008 como el rol inicial superusuario valia_app del servicio CI: la migración lo rechaza para evitar una falsa validación. No volver a aplicar 007 después de 008 en una base existente.
