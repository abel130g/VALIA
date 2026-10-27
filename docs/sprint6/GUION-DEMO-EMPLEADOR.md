# VALIA · Guion de demo (perspectiva del empleador) · Review #2

**Prepara:** Elbis Vallejos (PO). **Duración objetivo:** 6–7 minutos para la parte funcional.
**Personaje:** Carlos Martínez, encargado de planilla de *Tecnología Istmeña, S.A.* Quiere subir su planilla a SIPE sin que se la rechacen.

## 0. Preparación (antes de presentar)

1. Base limpia: `database/001` → `002` → `003` → `005` → `006` + permisos del README.
2. `.env` configurado, `npm run dev`, abrir `http://localhost:3000`.
3. Tener a mano los archivos de `docs/sprint6/dataset-demo/`:

| Archivo | Para qué sirve |
|---------|----------------|
| `planilla_octubre_demo.csv` | Flujo principal: 4 empleados, 4 NSS mal escritos y 1 anomalía de Seguro Social (fila 4) |
| `planilla_solo_anomalia.csv` | Caso "sin errores de datos pero con cálculo CSS incorrecto" |
| `planilla_noviembre.csv` | Planilla correcta para demostrar la alteración del original |

4. Borrar planillas de ensayos anteriores desde "Mis planillas".

## 1. Problema (30 s)

> "Hoy el empleador descubre los errores cuando SIPE le rechaza la planilla. VALIA los encuentra antes, sin cambiar su software de planilla y sin reemplazar SIPE."

## 2. Carga y validación (1 min)

1. Login con `carlos@tecnologiaistmena.com`.
2. "Cargar planilla" → `planilla_octubre_demo.csv` → Enviar.
3. **Se ve:** "Planilla recibida. Encontramos 4 errores de datos y 1 anomalía de cálculo CSS. Te llevamos al panel de revisión…"
4. **Se ve en revisión** (captura `04`): estado *Pendiente de corrección*, chips separados de errores y anomalías, integridad verificada, actividad con "Planilla cargada", y la fila 4 marcada con ⚠.

> Mensaje clave: "VALIA no solo revisa formato: recalcula la cuota obrera (9.75 % SS, 1.25 % SE) y compara con lo declarado."

## 3. Corrección y trazabilidad (2 min)

1. "Editar planilla". Corregir NSS (cédula sin guiones):
   - Fila 2 → `81234567` · Fila 3 → `82345678` · Fila 4 → `45678901` · Fila 5 → `83456789`
2. **Se ve** (captura `05`): cada corrección aparece al instante en "Actividad de la planilla" como *Dato corregido · Fila N · Número de Seguro Social · Por Carlos Martínez*. **No** se muestra el número escrito.
3. Fila 4, Sueldo → `1538.46` (el sueldo real con el que se calcularon las cuotas declaradas).
4. **Se ve** (captura `06`): "Planilla sin errores", se habilita "Marcar corregida".
5. "Marcar corregida" → revalida todo y descarga el Excel SIPE.
6. **Se ve** (captura `07`): *Completada · solo lectura*, aviso de descarga, actividad: *Excel SIPE descargado → Planilla revalidada → Datos corregidos…*. Abrir "Ver toda la actividad" (captura `08`).

> Mensaje clave: "Cada acción queda registrada: quién, qué, sobre qué planilla y cuándo. La bitácora no se puede editar."

## 4. Anomalía sin errores de datos (45 s)

1. Cargar `planilla_solo_anomalia.csv`.
2. **Se ve** (captura `03`): *1 anomalía CSS*, detalle "Seguro Social: declarado 150.00, esperado 117.00", **sin** botón de descarga.
3. Contar el antes/después (capturas `01` y `02`): antes decía "lista para descargar" y al descargar salía un JSON.

## 5. Integridad (1 min)

1. Cargar `planilla_noviembre.csv` (se descarga directo: sin errores). Abrir su revisión desde "Mis planillas".
2. Con la pantalla abierta, alterar el original en el servidor (simula manipulación):
   - PowerShell: `Add-Content storage\originales\<id> "linea inyectada"`
   - Bash: `echo "linea inyectada" >> storage/originales/<id>`
3. Clic en "Descargar de nuevo".
4. **Se ve** (captura `11`): aviso "No se puede descargar la planilla: se detectó una alteración…", tarjeta roja, acciones bloqueadas y evento *Alteración detectada · Sistema VALIA* en la actividad.

## 6. Historial (30 s)

"Mis planillas" (captura `12`): estados, quién subió cada planilla, errores/anomalías, indicador de integridad.

## 7. Cierre (30 s)

> "VALIA reduce errores antes de SIPE: valida datos, recalcula cuotas, protege el archivo original y deja trazabilidad completa. El empleador sigue usando su sistema de planilla y SIPE."

## Plan B

- Si Gemini no responde (CSV/Excel usan Gemini para mapear columnas): mostrar las capturas `docs/sprint6/evidencias/` en el mismo orden.
- Si algo falla en vivo, el usuario verá un mensaje claro (no un error técnico): también sirve para demostrar CA-S6-05.
