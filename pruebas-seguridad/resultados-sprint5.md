# Resultados pruebas de seguridad · Sprint 5

Fecha: 2026-10-20T03:46:06.730Z · Servidor: http://localhost:3000 · **40/40 PASSED**

| ID | Categoría | Caso | Esperado | Obtenido | Resultado |
|---|---|---|---|---|---|
| I-01 | Integridad (HU-08) | Carga de planilla genera registro con huella | id UUID | id 4f89de37… | PASSED |
| I-02 | Integridad (HU-08) | Planilla recién cargada se reporta íntegra | VERIFICADA | VERIFICADA | PASSED |
| I-03 | Integridad (HU-08) | El original se guarda con nombre UUID (no el del usuario) | storage/originales/<uuid> | existe | PASSED |
| I-04 | Integridad (HU-08) | Modificar un monto en el archivo original es detectado | ALTERADA | ALTERADA | PASSED |
| I-05 | Integridad (HU-08) | El historial también muestra la alteración | ALTERADA en listado | ALTERADA | PASSED |
| I-06 | Integridad (HU-08) | Descargar una planilla alterada se bloquea | 409 INTEGRIDAD_ALTERADA | 409 INTEGRIDAD_ALTERADA | PASSED |
| I-07 | Integridad (HU-08) | Editar una planilla alterada se bloquea | 409 | 409 INTEGRIDAD_ALTERADA | PASSED |
| I-08 | Integridad (HU-08) | Alteración mínima (1 byte) también se detecta | ALTERADA | ALTERADA | PASSED |
| I-09 | Integridad (HU-08) | Si el original desaparece, no se reporta como íntegro | ALTERADA | ALTERADA | PASSED |
| I-10 | Integridad (HU-08) | Al restaurar el original vuelve a ser íntegra | VERIFICADA | VERIFICADA | PASSED |
| A-01 | Control de acceso | Consultar sin sesión | 401 | 401 | PASSED |
| A-02 | Control de acceso | Cookie de sesión manipulada | 401 | 401 | PASSED |
| A-03 | Control de acceso | Token de sesión inventado | 401 | 401 | PASSED |
| A-04 | Control de acceso | Otra organización consulta la planilla (IDOR) | 404 | 404 | PASSED |
| A-05 | Control de acceso | Otra organización descarga la planilla | 404 | 404 | PASSED |
| A-06 | Control de acceso | Otra organización edita un empleado | 404 | 404 | PASSED |
| A-07 | Control de acceso | Otra organización elimina la planilla | 404 | 404 | PASSED |
| A-08 | Control de acceso | La planilla sigue intacta para su dueño | 200 sin cambios | 200 intacta | PASSED |
| A-09 | Control de acceso | El historial de otra organización no la muestra | no aparece | no aparece | PASSED |
| P-01 | Manipulación de parámetros | Path traversal en el id | 404 sin detalles internos | 404 | PASSED |
| P-02 | Manipulación de parámetros | Inyección SQL en el id | 404 sin detalles internos | 404 | PASSED |
| P-03 | Manipulación de parámetros | Id que no es UUID | 404 sin detalles internos | 404 | PASSED |
| P-04 | Manipulación de parámetros | Índice de empleado negativo | 400 | 400 | PASSED |
| P-05 | Manipulación de parámetros | Índice fuera de rango | 400 | 400 | PASSED |
| P-06 | Manipulación de parámetros | Índice no numérico | 400 | 400 | PASSED |
| P-07 | Manipulación de parámetros | Editar un campo no permitido (organizacionId) | 400 | 400 | PASSED |
| P-08 | Manipulación de parámetros | Prototype pollution (__proto__) | 400 | 400 | PASSED |
| S-01 | Payloads (HU-06) | XSS en el nombre de un empleado | rechazado o marcado como error y sin descarga | marcado como error · descarga 400 | PASSED |
| S-02 | Payloads (HU-06) | Fórmula de Excel en el nombre | rechazado o marcado como error y sin descarga | marcado como error · descarga 400 | PASSED |
| S-03 | Payloads (HU-06) | Inyección SQL en el nombre | rechazado o marcado como error y sin descarga | marcado como error · descarga 400 | PASSED |
| S-04 | Payloads (HU-06) | Texto malicioso en un monto | rechazado o marcado como error y sin descarga | marcado como error · descarga 400 | PASSED |
| S-09 | Payloads (HU-06) | La tabla de planillas sigue existiendo tras el intento de SQLi | 200 | 200 | PASSED |
| S-05 | Payloads (HU-06) | Nombre legítimo con tildes y Ñ se conserva | 200 | 200 | PASSED |
| S-06 | Payloads (HU-06) | Ejecutable disfrazado de .csv | 415 | 415 | PASSED |
| S-07 | Payloads (HU-06) | Archivo .exe | 400 | 400 | PASSED |
| S-08 | Payloads (HU-06) | CSV con 60 000 filas (DoS) | 413 | 413 | PASSED |
| E-01 | Errores seguros | JSON malformado en el login | 4xx sin traza | 400 | PASSED |
| E-02 | Errores seguros | Inyección SQL en el login | 401 | 401 | PASSED |
| E-03 | Errores seguros | Tipos inesperados en el login | 400 | 400 | PASSED |
| E-04 | Errores seguros | 6 intentos fallidos de login seguidos | 429 bloqueado | 429 | PASSED |
