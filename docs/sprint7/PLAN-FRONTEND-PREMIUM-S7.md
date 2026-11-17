# VALIA · Plan de rediseño premium del frontend (Sprint 7)

> Estado: **implementado en la rama `feat/s7-ui-premium` (sin commit)** · Fecha: 2026-11-16 · Alcance: carpeta `public/` (HTML, CSS y JS del navegador)
> Diferencias con este plan: el panel lateral de la revisión muestra integridad y actividad apiladas (sin pestañas), en pantallas estrechas la navegación es una barra inferior (sin panel deslizable). El modo oscuro, que este plan dejaba fuera (§2 y §9), sí se entregó después: selector Claro / Oscuro / Sistema en el menú de usuario (`public/tema.js`, variables en `public/css/tokens.css`). El contrato de API que asume el frontend está en `CONTRATO-API-FRONTEND-S7.md`.
> Actualización 2026-11-17: el frontend se adaptó al backend real de PB-11, PB-12 y PB-19 (fusionado desde `main`). El auditor usa sus rutas propias `/api/auditoria/*`, la revisión tiene una vista de solo lectura sin empleados para él, la bitácora lee la forma real de los eventos, eliminar respeta los 409 del backend y el historial del auditor exporta CSV. Detalle y pendientes de Backend en `CONTRATO-API-FRONTEND-S7.md`.

---

## 1. Resumen

El frontend actual es correcto y ordenado, pero se ve genérico: tarjetas blancas con borde y sombra, Inter + Poppins, y casi ninguna animación (hay **un solo** `@keyframes` en 2 427 líneas de CSS). Este plan lo lleva a un nivel premium sin cambiar el stack ni agregar dependencias.

Tres decisiones de fondo:

1. **Cero dependencias nuevas.** Todo en CSS moderno y JS nativo (View Transitions, `<dialog>`, Web Animations). No hay paso de build en el proyecto y VALIA pasa pruebas de Burp: cada librería o CDN externo es superficie de ataque y trabajo extra para Seguridad.
2. **El movimiento se concentra en los momentos raros** (cargar una planilla, dejarla sin errores, verificar integridad) y se mantiene casi invisible en lo que se usa a diario (tabla, filtros, edición de celdas). Así se ve elegante en la demo y no cansa en el uso real.
3. **El Sprint 7 manda.** PB-12 y PB-11 son el mínimo imprescindible. El rediseño se organiza para que lo visual (solo CSS) avance en paralelo sin bloquear al backend, y para que las pantallas nuevas del sprint (auditor, eventos nuevos, cuota patronal) ya nazcan con el sistema nuevo.

---

## 2. Diagnóstico del frontend actual

Stack: HTML estático + CSS + JS plano servidos por `express.static("public")` (`src/server.ts:59`). Cinco páginas: `login`, `index` (carga), `dashboard` (historial), `revision` (editor) y `profile`.

### 2.1 Lo que ya está bien y se conserva

- Paleta de marca coherente (azul marino `#173f5f` + verde `#20a67a`).
- Buen manejo de seguridad en la interfaz: `textContent`, `escapeHtml`, mensajes seguros (`mensajes.js`).
- Accesibilidad de base: `aria-live`, `role="alert"`, `sr-only`, `:focus-visible`.
- Módulos puros con pruebas (`trazabilidad.js`, `mensajes.js`, `src/tests/frontendS6.test.ts`).
- Textos claros y en voz activa. No se reescriben.

### 2.2 Problemas encontrados

| # | Área | Hallazgo | Evidencia |
|---|------|----------|-----------|
| 1 | Marca | El logo es un PNG de 1440×1080 (276 KB) con mucho margen, recortado con `object-fit: cover`. El lema queda ilegible y borroso. No hay favicon. | `styles.css:64-71`, `assets/valia2.png` |
| 2 | Tipografía | Inter + Poppins cargadas con `@import` desde Google Fonts: bloquea el render y es una petición a un tercero. | `styles.css:1` |
| 3 | Tipografía | Etiquetas de 9, 10 y 11 px en todo el dashboard y el perfil. Difíciles de leer. | `styles.css:1543`, `1578`, `1732`, `1891`, `2018` |
| 4 | Tipografía | Siete variantes distintas de "rótulo en mayúsculas" (`eyebrow`, `panel-kicker`, `profile-label`, `attention-kicker`, `login-kicker`, `user-dropdown-label`, `guide-label`). | `styles.css` |
| 5 | CSS | El archivo creció por etapas y se pisa a sí mismo: `.planilla-card` definida dos veces, `#resumen` tres, `.primary` tres, chips dos. Cerca de 80 colores escritos a mano fuera de las variables. | `styles.css:582` y `1786`; `783`, `1074`, `1087`; `355`, `652`, `745` |
| 6 | Layout | En la revisión, la tabla (lo más importante) queda debajo de integridad + actividad + resumen. En una laptop pequeña no se ve sin hacer scroll. | `revision.html:90-102` |
| 7 | Layout | La barra lateral no es fija: se va con el scroll y su pie queda al fondo de la página. La cabecera tampoco es fija. `100vh` en vez de `100dvh`. | `styles.css:26-30`, `48-56` |
| 8 | Layout | En móvil (≤650 px) la navegación se apila sin diseño propio. | `styles.css:1043-1059` |
| 9 | Estados | No hay estados de carga diseñados: "Cargando planilla…" en texto y métricas que saltan de 0 al valor real. | `revision.html:73`, `dashboard.js` |
| 10 | Estados | La carga puede tardar hasta 120 s y solo dice "Enviando…". Es el momento más largo y más frío de toda la app. | `app.js:51-58` |
| 11 | Componentes | Eliminar una planilla usa `confirm()` del navegador. | `dashboard.js:244` |
| 12 | Componentes | Tres sistemas de avisos distintos (`.status`, `.aviso`, `.global-access-notice`), el último con `z-index: 9999` y sin animación de salida. | `styles.css:488`, `2283`, `2057`; `auth.js:27` |
| 13 | Componentes | Menú de usuario aparece y desaparece de golpe. | `auth.js:129` |
| 14 | Iconos | Mezcla de SVG con glifos de texto (`▤`, `×`, `↗`, `→`, `⚠`, `@`, `••`, `✓`) y grosores de trazo de 1.5 a 2. | `index.html:118`, `login.html:44`, `63`, `revision.js:302` |
| 15 | Interacción | Tras guardar una celda se reconstruye la tabla completa: parpadea y se pierde el foco. | `revision.js:270`, `485` |
| 16 | Interacción | Sin `:active` en la mayoría de botones, sin `prefers-reduced-motion`, foco azul en unos sitios y verde en otros. | `styles.css:37`, `1068`, `2414` |
| 17 | Código | Estilos en línea dentro de JS. | `dashboard.js:190`, `revision.js:222`, `334`, `347` |
| 18 | Código | Barra lateral y cabecera copiadas en 4 archivos HTML. | `index.html`, `dashboard.html`, `revision.html`, `profile.html` |

---

## 3. Dirección de diseño: "Precisión serena"

VALIA protege planillas ante la CSS. Lo premium aquí no es lo llamativo: es que todo se sienta **exacto, calmado y confiable**, como una herramienta financiera bien hecha. Referencias de tono: paneles de Stripe, Linear y Mercury.

### 3.1 Tipografía

| Uso | Fuente | Detalle |
|-----|--------|---------|
| Interfaz y títulos | **Geist** (variable, licencia OFL) | Pesos 400/500/600. Títulos con tracking negativo y `text-wrap: balance`. |
| Datos | **Geist Mono** | ID de planilla, huella SHA-256, montos y NSS de la tabla, fechas de bitácora. |

- Se alojan en `public/assets/fonts/` como `.woff2` con `preload` y `font-display: swap`. Se elimina el `@import` de Google.
- Escala fija de 7 tamaños (12 / 13 / 14 / 16 / 20 / 28 / 40 px). **Mínimo 12 px.**
- Un solo estilo de rótulo (`.rotulo`) reemplaza las siete variantes; se reduce su uso a uno por sección.
- Cifras siempre con `font-variant-numeric: tabular-nums`.

### 3.2 Color y superficies

Se mantiene la identidad (marino + verde) y se ordena en variables:

| Grupo | Variables | Nota |
|-------|-----------|------|
| Marca | `--marino-950…600`, `--verde-600…300` | El verde es el **único** acento. |
| Neutros | `--gris-0…900` | Todos teñidos hacia el marino (una sola familia fría). |
| Estados | `--ok`, `--aviso`, `--peligro`, `--info` + fondo y borde de cada uno | Mismos significados de hoy: verde verificada, ámbar pendiente, rojo alterada. |
| Superficies | `--fondo`, `--superficie`, `--superficie-elevada`, `--linea` | Fondo gris muy claro con tinte frío. |
| Sombras | `--sombra-1…3` | Dos capas, teñidas de marino, una sola dirección de luz. |
| Radios | `--radio-s 6`, `--radio-m 10`, `--radio-l 16` | Menor adentro, mayor en contenedores. |

Tratamientos:

- **Barra lateral:** marino profundo con un resplandor radial verde muy tenue arriba y textura de grano fino (SVG local). Hoy es un degradado lineal plano.
- **Tarjetas:** borde de 1 px muy suave + sombra en capas, en lugar de borde gris marcado + sombra casi invisible.
- **Cabecera:** fija, translúcida con `backdrop-filter` y línea inferior que aparece al hacer scroll.
- **Modo oscuro:** queda preparado por las variables, pero **no** se entrega en este sprint (ver §9).

### 3.3 Marca e iconos

- Redibujar el logo como **SVG** (escudo con check + palabra VALIA) en versiones clara y oscura. Menos de 3 KB frente a 276 KB, nítido a cualquier tamaño.
- Favicon SVG con el escudo.
- Un solo juego de iconos en `assets/icons.svg` (sprite local con `<use>`), trazo 1.75 uniforme. Se retiran los glifos de texto.

### 3.4 El motivo propio: el sello de integridad

Lo que diferencia a VALIA es la huella SHA-256. Se convierte en el elemento visual de la marca:

- **Sello de integridad:** escudo cuyo check se dibuja con trazo (una sola vez) cuando el backend confirma `VERIFICADA`.
- **Huella en monoespaciada**, agrupada de 4 en 4 con botón de copiar. Solo para el rol auditor y solo si la API la entrega (hoy el frontend no la muestra a propósito; ver §6.1).
- **Estado alterado:** sin sacudidas ni parpadeos en bucle. Un cambio de color firme, icono de alerta y acciones bloqueadas. La seriedad se comunica con quietud.

---

## 4. Sistema de movimiento

### 4.1 Reglas

- Solo se animan `transform` y `opacity`.
- La interfaz se mueve en menos de 300 ms. Solo la carga de planilla y los momentos de éxito pueden durar más.
- Toda animación respeta `prefers-reduced-motion` (se reemplaza por un fundido corto, no se elimina la información).
- Los efectos de hover van dentro de `@media (hover: hover) and (pointer: fine)`.
- Nada animado bloquea un clic o una tecla.

### 4.2 Variables

```css
--dur-1: 120ms;   /* presión de botones */
--dur-2: 180ms;   /* menús, chips, avisos */
--dur-3: 260ms;   /* diálogos, paneles */
--dur-4: 480ms;   /* momentos de éxito */
--ease-out:    cubic-bezier(0.23, 1, 0.32, 1);
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--ease-panel:  cubic-bezier(0.32, 0.72, 0, 1);
```

### 4.3 Animaciones que sí se hacen

| # | Dónde | Hoy | Propósito | Frecuencia | Movimiento propuesto |
|---|-------|-----|-----------|------------|----------------------|
| 1 | Navegación entre páginas | Recarga en blanco | Evitar un cambio brusco | Ocasional | View Transitions entre documentos (`@view-transition { navigation: auto }`). Barra lateral y cabecera quedan quietas; solo `main` hace fundido + 8 px de subida, `--dur-2 --ease-out`. El indicador del menú activo se desliza de un ítem al otro. Navegadores sin soporte: se comportan como hoy. |
| 2 | Historial → Revisión | Salto de página | Continuidad espacial | Ocasional | El nombre del archivo de la tarjeta se transforma en el título de la revisión (mismo `view-transition-name` asignado al hacer clic). |
| 3 | Carga de planilla (`index`) | "Enviando…" hasta 120 s | Retroalimentación + deleite | Rara | Ver §4.4. |
| 4 | Revisión: celda corregida | La tabla entera se repinta | Indicar estado | Ocasional | Solo la celda cambia: fondo verde que se desvanece en 600 ms. El chip "N errores" baja su número con un deslizamiento vertical de `--dur-2`. |
| 5 | Revisión: planilla llega a 0 errores | Cambia el texto | Deleite | Rara | El resumen pasa de ámbar a verde con fundido cruzado y el check se dibuja (`stroke-dashoffset`, `--dur-4`). Una sola vez. |
| 6 | Sello de integridad | Aparece estático | Indicar estado | Ocasional | Escala 0.96 → 1 + opacidad, luego trazo del check en 400 ms. Solo en la primera aparición de la página. |
| 7 | Dashboard: primera carga | Lista vacía y luego todo de golpe | Evitar cambio brusco | Ocasional | Esqueletos con brillo suave → tarjetas con escalonado de 40 ms (máximo 8), opacidad + 6 px. Métricas con conteo de 0 al valor en 500 ms. **No** se repite al filtrar. |
| 8 | Filtros del historial | Cambio instantáneo | Indicar estado | Decenas/día | Píldora activa que se desliza bajo el filtro elegido (`--dur-2`). La lista solo hace fundido de 120 ms. |
| 9 | Menú de usuario | Aparece de golpe | Continuidad espacial | Ocasional | Escala 0.96 → 1 + opacidad con origen arriba a la derecha, entrada `--dur-2`, salida 100 ms. |
| 10 | Avisos (toasts) | Entran con animación, salen de golpe | Continuidad espacial | Ocasional | Entran y salen por el mismo borde (`translateY(-100%)` + opacidad). Se apilan. |
| 11 | Diálogo de eliminar | `confirm()` nativo | Evitar cambio brusco | Rara | `<dialog>` propio: fondo con desenfoque, tarjeta 0.96 → 1 en `--dur-3`. |
| 12 | Línea de tiempo (actividad) | "Ver toda la actividad" salta | Indicar estado | Ocasional | Apertura con `grid-template-rows: 0fr → 1fr` + opacidad. Un evento nuevo entra deslizándose y queda resaltado 1,5 s. |
| 13 | Botones | Sin presión | Retroalimentación | Decenas/día | `:active { transform: scale(0.97) }`, `--dur-1 --ease-out`. Flechas que avanzan 3 px en hover. |
| 14 | Zona de arrastre | Cambia el color | Retroalimentación | Rara | Al arrastrar: el borde punteado avanza, el icono sube 4 px, fondo verde tenue. Al soltar: la ficha del archivo entra con escala. |
| 15 | Login | Estático | Deleite (primera impresión) | Rara | Panel de marca con malla de degradado que deriva muy lento (40 s, pausada con movimiento reducido), texto con entrada escalonada, y sacudida horizontal breve (240 ms) si las credenciales fallan. |

### 4.4 El momento estrella: cargar una planilla

Es lo que más se verá en la demo y hoy es lo más plano. Propuesta honesta (sin inventar progreso):

1. **Subida real:** barra con el porcentaje verdadero de subida del archivo.
2. **Validación:** indicador indeterminado con el sello de VALIA "respirando" y mensajes que rotan cada pocos segundos ("Leyendo el archivo", "Validando documentos y NSS", "Revisando cuotas CSS"). Se presentan como lo que VALIA hace, no como porcentaje.
3. **Resultado:**
   - Sin errores: el sello se completa, check dibujado, tarjeta de éxito con el nombre del Excel descargado.
   - Con errores: tarjeta ámbar con el conteo y transición directa a la revisión (reemplaza el `setTimeout` de 1,5 s por una transición con continuidad).
   - Error: tarjeta roja con el mensaje seguro actual.

### 4.5 Animaciones que **no** se hacen (y por qué)

- **Filas de la tabla de revisión** entrando en cascada o con hover animado. Son datos que el usuario lee y corrige: el movimiento estorba.
- **Abrir el editor de una celda.** Se hace decenas de veces seguidas y con teclado; debe ser instantáneo.
- **Pulso o parpadeo continuo** en celdas con error o en la alerta de integridad. Cansa y resta seriedad.
- **Conteo animado de métricas al filtrar o buscar.** Solo en la primera carga.
- **Parallax, scroll con inercia, cursor personalizado, tarjetas inclinadas 3D.** Propios de un sitio de marketing, no de una herramienta de trabajo.
- **Brillo que sigue al cursor** en tarjetas de datos. Solo se permite, muy tenue, en el panel de marca del login.

---

## 5. Rediseño por pantalla

### 5.1 Estructura común

- Barra lateral fija (`position: sticky; height: 100dvh`), logo SVG, indicador activo deslizante, bloque de usuario abajo.
- Cabecera fija translúcida con migas, acción principal y menú de usuario.
- En ≤900 px la barra lateral se vuelve un panel deslizable con botón de menú; en ≤650 px, barra inferior con las 2–3 secciones.
- Enlace "Saltar al contenido" para teclado.
- Página 404 con marca.

### 5.2 Login

- Panel de marca: malla de degradado, grano, sello grande semitransparente como marca de agua, titular con entrada escalonada.
- Formulario: iconos reales (sobre y candado), botón de ver contraseña con icono de ojo, estado de carga dentro del botón, errores junto al campo.
- Se quita la tarjeta-dentro-de-panel: el formulario respira directamente sobre el fondo.

### 5.3 Cargar planilla

- La zona de arrastre pasa a ser la protagonista (más alta, con ilustración lineal de una hoja y el escudo).
- La guía lateral "Antes de enviar" se convierte en tres pasos compactos con iconos.
- Flujo de carga de §4.4.

### 5.4 Mis planillas

- Métricas como franja única de 4 cifras con separadores finos (en vez de 4 tarjetas iguales), cada una clicable como filtro.
- Tarjeta "Requiere atención" más contundente y con acción clara.
- Historial como **lista densa tipo tabla**: icono por tipo de archivo (CSV/XLSX/PDF), nombre, empresa · período, estado, integridad, fecha relativa, acciones que aparecen al pasar el cursor (siempre visibles en táctil).
- ID en monoespaciada con copiar al clic.
- Esqueletos de carga y estados vacíos ilustrados.
- Diálogo propio para eliminar, con la nota "El borrado queda registrado en la bitácora de auditoría, junto con la actividad anterior de la planilla" (el backend ya lo registra: evento `PLANILLA_ELIMINADA` y migración 009). No se ofrece eliminar planillas completadas ni alteradas (el backend responde 409).

### 5.5 Revisión

Cambio de estructura para que la tabla sea lo primero:

- **Cabecera compacta fija:** nombre del archivo, estado, chips y acciones. Una sola acción primaria visible a la vez.
- **Dos columnas en pantallas anchas:** tabla a la izquierda; a la derecha, panel lateral plegable con pestañas **Integridad** y **Actividad**. En pantallas estrechas, el panel pasa a pestañas sobre la tabla.
- **Tabla:** cabecera y primera columna fijas con sombra al desplazar, montos alineados a la derecha en monoespaciada, celdas con error con indicador y mensaje en una burbuja (no dentro de la celda, que hoy la deforma), barra inferior "Error 1 de 3 · Siguiente" para saltar entre errores.
- **Guardado por celda sin repintar la tabla** (corrige el hallazgo 15): se actualiza solo la fila afectada y se conserva foco y scroll.
- Esqueleto de tabla en lugar de "Cargando planilla…".

### 5.6 Perfil

- Tarjeta de identidad con avatar, rol como insignia y organización.
- Bloque de seguridad con el sello y datos de sesión.
- Para el auditor: aviso permanente "Acceso de solo lectura".

---

## 6. Interfaz de las historias del Sprint 7

El rol Frontend + Product Owner tiene asignado: eventos nuevos en la vista de actividad, contrato de API del panel (PB-18) y validación de criterios. Estas piezas dependen del backend; aquí queda definido cómo se verán.

### 6.1 PB-11 · Rol auditor (solo lectura)

- **Modo auditor en toda la app:** franja fina bajo la cabecera, "Modo auditor · solo lectura", e insignia en el menú de usuario.
- **Se ocultan** cargar, editar, marcar corregida y eliminar. Es solo presentación: el backend sigue siendo quien autoriza.
- **Navegación propia:** "Planillas" (todas las organizaciones, con columna y filtro de organización), "Bitácora" (eventos de todo el sistema con filtros por tipo, organización, usuario y fecha).
- **Integridad:** sello y fecha de la última verificación; "Sin verificar" cuando no hay resultado guardado. La huella SHA-256 con copiar queda preparada, pero el backend no la expone (no se muestra).
- **Detalle de planilla para el auditor:** misma página de revisión en modo solo lectura, con ficha de datos (organización, RUC, archivo, tamaño, fechas, quién la subió, totales) y errores por fila/campo/mensaje; sin tabla de empleados.
- **Exportar CSV (HU-11):** desde el historial, generado en el navegador con las planillas filtradas.
- **Implementado** contra `/api/auditoria/organizaciones`, `/api/auditoria/planillas[/:id[/eventos]]` y `/api/auditoria/eventos`. La bitácora filtra por organización, tipo y fechas en el servidor (sin filtro por usuario: el backend no lo ofrece).

### 6.2 PB-12 · Bitácora y reemplazo atómico

- **Eventos nuevos en `trazabilidad.js`:** planilla eliminada, descarga de la carga inicial, y la descarga posterior diferenciada. Los nombres exactos de `tipo_evento` se toman del backend.
- **Reemplazo:** el evento "Nueva versión cargada" muestra un enlace a la versión anterior si la API lo permite.
- **Historial:** una planilla eliminada deja de listarse, pero el auditor la ve en la bitácora con el evento de borrado.
- **Pruebas:** nuevo `src/tests/frontendS7.test.ts`. Se conservan las clases y textos que ya verifica `frontendS6.test.ts` (`traza-item`, "Ver toda la actividad", etc.).

### 6.3 PB-19 · Cuota patronal por período

- Chip en la cabecera de revisión: "Cuota patronal 13,25 %" (período al pasar el cursor), o "Cuota patronal no verificable" si el documento no trae período.
- En las anomalías CSS, el mensaje del backend ya indica la tasa vigente en el período.
- Avisos no bloqueantes con `problemasPlanilla` (carga y revisión) y con el motivo cuando la cuota patronal no se pudo verificar.
- **Implementado** a partir de `verificacionCSS[i].conceptos` (concepto `cuotaPatronal`, `tasaPorcentaje` o `null`): el backend no envía una tasa por planilla.

### 6.4 PB-18 · Panel de supervisión (contratos para el Sprint 9)

No se construye ahora, pero el sistema de diseño ya entrega las piezas que usará: cifra destacada, tabla densa, filtros, insignias de estado y variables de color para gráficos. Así el Sprint 9 solo ensambla.

---

## 7. Arquitectura técnica

### 7.1 CSS

`styles.css` se divide en archivos enlazados directamente (sin `@import`, sin build), ordenados con `@layer`:

```
public/css/
  tokens.css        variables: color, tipografía, espacio, radios, sombras, movimiento
  base.css          reset, tipografía, foco, utilidades
  layout.css        barra lateral, cabecera, contenedor, responsive
  components.css    botones, chips, tarjetas, tabla, toasts, diálogo, esqueletos, línea de tiempo
  motion.css        keyframes, view transitions, movimiento reducido
  pages/*.css       login, carga, dashboard, revision, perfil, auditoria
```

Se eliminan las definiciones duplicadas y los colores sueltos. Objetivo: de 2 427 a unas 1 600 líneas con más funcionalidad.

### 7.2 JavaScript

- Nuevo `public/ui.js` (sin dependencias): `toast()`, `confirmar()` con `<dialog>`, esqueletos, conteo de cifras, ayudas de View Transitions y `prefers-reduced-motion`.
- Los tres sistemas de avisos se unifican en `toast()` + avisos en línea.
- Se mueven a clases los estilos en línea (`dashboard.js:190`, `revision.js:222`, `334`, `347`).
- `revision.js`: repintado por fila en lugar de tabla completa.
- `mensajes.js` y `trazabilidad.js` conservan su API pública.

### 7.3 Seguridad (coordinado con el rol de Seguridad)

- Fuentes, iconos y logo servidos desde el propio servidor: **ninguna petición a terceros**.
- Sin `eval`, sin scripts en línea, sin atributos `style` en HTML generado. Deja el frontend listo para una CSP estricta (`default-src 'self'`) si Seguridad decide añadirla.
- Se mantiene `textContent` / `escapeHtml` en todo dato que venga del servidor.
- Las restricciones visuales del auditor son comodidad, no control de acceso.

### 7.4 Accesibilidad y rendimiento

- Contraste AA en todo el texto; tamaño mínimo 12 px; zonas táctiles de 40 px.
- Un solo estilo de foco (anillo verde de 2 px con separación).
- `<dialog>` nativo (atrapa el foco y cierra con Escape).
- Presupuesto: fuentes ≤ 130 KB, CSS ≤ 45 KB, logo ≤ 3 KB, 0 KB de librerías.

---

## 8. Fases de trabajo

Cada fase es un merge request pequeño contra `main`, con pipeline en verde (regla del sprint).

| Fase | Contenido | Toca JS | Riesgo | Esfuerzo |
|------|-----------|---------|--------|----------|
| **F0** | Rama `feat/s7-ui-premium`, capturas "antes", servidor de vista previa con datos simulados | No | Nulo | 1 h |
| **F1** | Variables, fuentes locales, logo SVG, favicon, sprite de iconos, división del CSS | No | Bajo | 4–5 h |
| **F2** | Estructura común (barra lateral fija, cabecera, responsive) y componentes base (botones, chips, tarjetas, campos) | Mínimo | Bajo | 4–5 h |
| **F3** | `ui.js`: toasts, diálogo, esqueletos; sistema de movimiento y View Transitions | Sí | Medio | 4–5 h |
| **F4** | Login + Cargar planilla (flujo estrella de §4.4) | Sí | Medio | 4–5 h |
| **F5** | Mis planillas | Sí | Medio | 3–4 h |
| **F6** | Revisión (nueva estructura, tabla, repintado por fila) | Sí | **Alto** | 6–8 h |
| **F7** | Interfaz del Sprint 7: eventos nuevos, modo auditor, chip de cuota patronal, pruebas `frontendS7` | Sí | Medio (depende del backend) | 5–7 h |
| **F8** | Perfil, 404, pulido, revisión de accesibilidad y movimiento reducido | Poco | Bajo | 3 h |

### Corte para el martes

Si el tiempo aprieta, este es el orden de recorte (de lo último que se sacrifica a lo primero):

1. **F7 parcial:** eventos nuevos en la actividad + modo auditor básico. Es lo que exige el sprint.
2. **F1 + F2:** con solo esto la app ya se ve distinta en todas las pantallas y no hay riesgo funcional.
3. **F3 + F4:** transiciones y el flujo de carga, lo que más luce en la demo.
4. **F5.**
5. **F6:** es la más riesgosa; si no hay margen, la revisión recibe solo el estilo nuevo (F1–F2) y su reestructura pasa al Sprint 8.
6. **F8.**

---

## 9. Decisiones que necesito de ti

| # | Decisión | Mi recomendación |
|---|----------|------------------|
| 1 | ¿Qué martes es la entrega: 17 o 24 de noviembre? | Si es el 17, hacer solo el corte 1–3. |
| 2 | Tipografía: Geist + Geist Mono, o mantener Inter/Poppins | Geist. Es el cambio con más efecto y menos riesgo. |
| 3 | Modo oscuro | Dejarlo fuera de este sprint. Las variables lo dejan listo para después. |
| 4 | Reestructurar la revisión (F6) en este sprint | Solo si F7 ya está cerrada. |
| 5 | Redibujar el logo en SVG | Sí. ¿Existe el archivo vectorial original? Si no, lo redibujo a partir del PNG y lo validan. |
| 6 | Alcance de las pantallas del auditor | Confirmar con Backend qué endpoints de PB-11 estarán listos. |

---

## 10. Cómo se verifica

- `npm test` y `npm run build` en verde en cada merge request (incluye `frontendS6.test.ts` sin cambios y el nuevo `frontendS7.test.ts`).
- Revisión visual en 1440, 1024, 768 y 375 px con el servidor de vista previa.
- Recorrido completo con teclado y con "reducir movimiento" activado.
- Capturas antes/después por pantalla en `docs/evidencias/` para la demo y la validación de criterios del PO.
- Repetir el guion de `docs/sprint6/GUION-DEMO-EMPLEADOR.md` de principio a fin sobre la interfaz nueva.
