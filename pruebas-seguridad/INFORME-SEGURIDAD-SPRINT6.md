# VALIA - Informe de Seguridad Sprint 6

Responsable: Wanytchy Joseph. Rama: `seguridad/sprint6-pruebas`.

## Estado actual

Validación local: **build OK, regresión 59/59, seguridad 51/51 y npm audit con 0 vulnerabilidades reportadas**. Fixtures retirados y sesiones revocadas. Fecha UTC exacta de la última matriz: 2026-10-27T03:22:46.092Z.

Las pruebas nuevas del equipo, la regresión y la matriz de seguridad son métricas distintas. No presentar la línea base S5 de 46/46 y 40/40 como pruebas nuevas S6. La matriz de 51 casos repite controles existentes y amplía cobertura; no son 51 ataques nuevos.

Se incorporó main en `4599c96`, con backend, frontend y CI del equipo. Se aplicaron 007 y 008 con respaldos privados. No se importó el volcado completo con datos y sesiones. La restauración de las cuatro pruebas del normalizador ya estaba integrada por el equipo y no es una diferencia final de Seguridad contra main.

## Hallazgos y cambios

| Hallazgo | Antes | Corrección y evidencia |
|---|---|---|
| Validación tardía en PATCH | Scripts, fórmulas, texto SQL y montos inválidos se guardaban con errores de validación | Validar un candidato antes de persistir y registrar CAMPO_CORREGIDO; 400 y datos/eventos sin cambios |
| Errores internos por entrada | Nombre de 256 caracteres y NUL provocaban 500 | Límite de entrada, rechazo de controles y longitud conjunta conforme a nombre_completo VARCHAR(255); ahora 400 |
| Bitácora con permisos excesivos | Después de 007 el trigger bloqueaba UPDATE, pero DELETE y TRUNCATE directos seguían permitidos | 008 separa propietario del esquema/tabla/función y concede solo SELECT/INSERT al runtime; D-01..04 aprobados |
| Dependencias con avisos | npm audit: 2 altas | body-parser 2.3.0 a 2.4.0 y multer 2.4.0 a 2.5.0, por npm update compatible; auditoría: 0 |

No se demostró ejecución de SQL, XSS ni comandos en las entradas anteriores; se corrigió su aceptación/persistencia tardía. Los casos positivos conservan exactamente JOSÉ ÑÁÑEZ, O'NEILL y PÉREZ-GÓMEZ. Se reutiliza el validador de negocio, sin lista de palabras SQL prohibidas. Se limita también el documento/pasaporte.

La prueba de trazabilidad ahora usa correo con UUID, limpieza en finally, cierre del pool y borrado del fixture por su planilla sin DELETE directo de eventos.

## Cobertura de seguridad

| Frente | Cantidad | Cobertura |
|---|---:|---|
| Trazabilidad HTTP | 7 | Dueño, actor, eventos falsos y ausencia de rutas POST/PATCH/DELETE de eventos |
| Sesiones y aislamiento | 11 | Sin sesión, cookie manipulada, token inventado, acceso cruzado a detalle/eventos/descarga/edición/revalidación/borrado, listado e invariantes |
| Parámetros | 4 | ID inválido, SQL en ID, traversal e inexistente |
| Error seguro | 1 | JSON malformado en edición |
| Payloads/compatibilidad | 17 | XSS, fórmula, SQL, comando, tipos, proto, longitud, NUL, montos y nombres legítimos |
| SQL de bitácora | 4 | Privilegios y operaciones reales UPDATE/DELETE/TRUNCATE, revertidas |
| Integridad | 7 | Archivo intacto, un byte alterado, 409 para descarga/edición/revalidación, evento y restauración |
| Total | **51** | **51 PASSED, limpieza OK** |

Los fixtures se crean directamente en PostgreSQL y los archivos son sintéticos. La matriz no prueba carga/extracción CSV/XLSX/PDF ni eventos de carga generados por la aplicación, y no equivale a reejecutar todos los 40 casos S5. Las operaciones SQL se ejecutan dentro de SAVEPOINT/ROLLBACK; no quedan datos existentes modificados.

Evolución observada: 23/23 inicial; 28/41 al ampliar la matriz; 40/41 tras corregir entradas; 48/51 después de 007 y ampliar integridad/operaciones SQL; 51/51 tras 008. Los JSON/Markdown de resultados se reemplazan en cada corrida y contienen la última ejecución, no el historial completo.

## Evidencias reales de Burp

Capturas originales de Burp Community v2026.8 en la PC local, asistidas con control de aplicaciones y sin modificar imágenes:

- S6-07-burp-dueno-200.jpg: Carlos recibe 200 al consultar eventos del fixture de su organización.
- S6-08-burp-idor-404.jpg: Ana recibe 404 al consultar el mismo UUID desde otra organización.
- S6-09-burp-payload-400.jpg: el dueño envía un script en nombre por PATCH y recibe 400 con mensaje de validación.

Se capturaron solicitudes con un listener en loopback 8081 y se reenviaron desde Repeater a localhost:3000. El puerto 8080 estaba ocupado por Tomcat. No se cambió el proxy de Windows/navegador. Se retiró el fixture y se revocaron las dos sesiones después de las capturas: las cookies visibles ya no son utilizables. Los archivos privados con cookies fueron retirados. La utilidad evidencia-burp-sprint6.mjs permite preparar/limpiar otro fixture sin Gemini.

Las capturas de consola tomadas por el integrante son evidencia adicional; no se afirma haber inspeccionado archivos que no fueron adjuntados.

## Migración 008

Aplicar después de 007 con un administrador distinto de valia_app, con respaldo. El asistente aplicar-permisos-sprint6.ps1 solicita la clave sin mostrarla y respalda antes de ejecutar. Los respaldos contienen datos y están excluidos de Git. La propuesta SQL preliminar quedó sustituida por 008.

No volver a ejecutar 007 después de 008 en una base existente: su GRANT ALL restablecería privilegios. Validar siempre con la conexión real de valia_app. La protección del trigger 007 se confirmó con P0001; después de 008 las tres operaciones destructivas directas responden 42501 por permisos.

## CI

La propuesta conserva PostgreSQL 18 de Diego, agrega 008 y ejecuta los 51 casos con rol restringido. El servicio inicia como valia_ci_admin y aplica migraciones; valia_app se crea sin superusuario ni creación de roles/bases y ejecuta servidor/pruebas. Los datos de dos organizaciones son fixtures del servicio efímero; no requiere Gemini.

Se usa npm ci, espera de inicio acotada, cierre del servidor al salir y artefactos de resultados/log. Validación remota del código cc13857: [pipeline 2994273149](https://gitlab.com/valia-team/VALIA/-/pipelines/2994273149) finalizado en success. Build y test_project aprobaron; el log confirma 59/59 de regresión, db:test correcto y 51/51 de seguridad con limpieza OK. [MR !11](https://gitlab.com/valia-team/VALIA/-/merge_requests/11) abierto hacia main, sin merge automático. La base local usa PostgreSQL 16.

## Dependencias y fuentes

proxy-addr ya estaba en 2.0.8 en HEAD e instalación. No se aplicó el stash viejo, que se conserva. No se usó npm audit fix --force.

- [Aviso oficial body-parser](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828): el parser JSON global usa opciones por defecto; actualización a 2.4.0.
- [Aviso oficial multer](https://github.com/expressjs/multer/security/advisories/GHSA-q7qp-rjg7-q26m): requiere filtro asíncrono; VALIA usa filtro síncrono. Se actualizó preventivamente a 2.5.0.

Auditoría guardada en docs/evidencias/audit-sprint6.json. Cero avisos de npm audit no demuestra ausencia total de vulnerabilidades.

## Riesgos residuales y cierre

- ON DELETE CASCADE sigue eliminando eventos al borrar/reemplazar planillas. 008 protege operaciones directas; no se afirma conservación histórica completa. Acordar retención y posible borrado lógico.
- Localmente valia_app sigue siendo propietario de la base y otras tablas. Separar toda administración del runtime antes de producción. La CI propuesta usa una base propiedad del administrador.
- Rotación de Gemini no verificada. Cada integrante debe usar su propia clave.
- El limitador de login IP/correo sigue en memoria; persistencia y límite por IP quedan para producción.
- Roles adicionales, extracción y límites frontend/backend no están cubiertos por estos 51 casos.
- Presupuesto/factura no se calculan: el plan los deja pendientes del criterio del equipo.
- Requiere revisión, merge y repetir controles sobre la versión final. No se hace push directo ni merge a main.

## Reproducción

```powershell
cd C:\Users\sabba\Desktop\VALIA
npm run build
npm test
npm audit
# npm run dev en otra terminal; migraciones aplicadas en orden hasta 008.
node pruebas-seguridad/pruebas-sprint6.mjs
```

No versionar .env, originales, objetos de ataque ni respaldos.
