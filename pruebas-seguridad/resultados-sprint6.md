# Seguridad Sprint 6 - Acceso y trazabilidad

Accesos HTTP, trazabilidad, rechazo temprano de payloads y permisos SQL sobre fixture sintético; no cubre carga, integridad completa S5 ni auditoría de dependencias.

Fecha UTC: 2026-10-27T02:48:22.018Z
Resultado: 40/41 PASSED. Limpieza: OK.

| ID | Caso | Esperado | Obtenido | Resultado |
|---|---|---|---|---|
| T-01 | Dueño consulta eventos | 200 y evento sintético | 200 | PASSED |
| T-02 | Evento identifica al actor | USUARIO y nombre del dueño | USUARIO | PASSED |
| A-01 | Eventos sin sesión | 401 sin fuga | 401 | PASSED |
| A-02 | Eventos con token inventado | 401 sin fuga | 401 | PASSED |
| A-03 | Eventos con cookie manipulada | 401 sin fuga | 401 | PASSED |
| A-04 | Otra organización consulta eventos | 404 sin fuga | 404 | PASSED |
| A-05 | Otra organización consulta detalle | 404 sin fuga | 404 | PASSED |
| A-06 | Otra organización descarga | 404 sin fuga | 404 | PASSED |
| A-07 | Otra organización edita | 404 sin fuga | 404 | PASSED |
| A-08 | Otra organización revalida | 404 sin fuga | 404 | PASSED |
| A-09 | Otra organización elimina | 404 sin fuga | 404 | PASSED |
| A-10 | Historial ajeno no contiene el fixture | 200 sin fixture | 200 | PASSED |
| A-11 | Dueño conserva el registro tras ataques | 200 y JUAN | 200 | PASSED |
| T-03 | Ataques no crean eventos de modificación | sin CAMPO_CORREGIDO/PLANILLA_CORREGIDA/ARCHIVO_DESCARGADO | 200 | PASSED |
| P-01 | ID manipulado/inexistente en eventos | 404 sin fuga | 404 | PASSED |
| P-02 | ID manipulado/inexistente en eventos | 404 sin fuga | 404 | PASSED |
| P-03 | ID manipulado/inexistente en eventos | 404 sin fuga | 404 | PASSED |
| P-04 | ID manipulado/inexistente en eventos | 404 sin fuga | 404 | PASSED |
| T-POST | No existe escritura HTTP de bitácora con POST | 404 | 404 | PASSED |
| T-PATCH | No existe escritura HTTP de bitácora con PATCH | 404 | 404 | PASSED |
| T-DELETE | No existe escritura HTTP de bitácora con DELETE | 404 | 404 | PASSED |
| T-04 | Bitácora no incorpora evento inventado | sin EVENTO_FALSO | 200 | PASSED |
| E-01 | JSON malformado en edición | 400 sin fuga | 400 | PASSED |
| S-01 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-02 | Entrada inválida en apellido | 400 sin cambios ni evento | 400 | PASSED |
| S-03 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-04 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-05 | Entrada inválida en sueldo | 400 sin cambios ni evento | 400 | PASSED |
| S-06 | Entrada inválida en numeroSeguroSocial | 400 sin cambios ni evento | 400 | PASSED |
| S-07 | Entrada inválida en tipoDocumento | 400 sin cambios ni evento | 400 | PASSED |
| S-08 | Entrada inválida en numeroDocumento | 400 sin cambios ni evento | 400 | PASSED |
| S-09 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-10 | Entrada inválida en __proto__ | 400 sin cambios ni evento | 400 | PASSED |
| S-11 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-12 | Entrada inválida en nombre | 400 sin cambios ni evento | 400 | PASSED |
| S-13 | Entrada inválida en sueldo | 400 sin cambios ni evento | 400 | PASSED |
| S-14 | Entrada inválida en sueldo | 400 sin cambios ni evento | 400 | PASSED |
| S-15 | Conserva nombre legítimo: JOSÉ ÑÁÑEZ | 200 y valor exacto | 200 | PASSED |
| S-16 | Conserva nombre legítimo: O'NEILL | 200 y valor exacto | 200 | PASSED |
| S-17 | Conserva nombre legítimo: PÉREZ-GÓMEZ | 200 y valor exacto | 200 | PASSED |
| D-01 | Permisos SQL de bitácora | sin UPDATE, DELETE ni TRUNCATE | {"modificar":true,"borrar":true,"vaciar":true} | FAILED |
