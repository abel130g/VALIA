/**
 * Pruebas nuevas Sprint 8 · Frontend (PB-13, PB-17, PB-15 · HU-10)
 *  - FE-S8-01..03: cliente de API común (CSRF tolerante, mensajes del servidor)
 *  - FE-S8-04..05: login (429 con cuenta regresiva, 403, intentos restantes)
 *  - FE-S8-06..09: gestión de usuarios y organización activa
 *  - FE-S8-10..11: aviso de privacidad y reglas CSP de las páginas nuevas
 *  - FE-S8-12..13: arreglos de deuda del Sprint 7 (período, contador de la bitácora, sesión)
 *  - FE-S8-14: aviso de reemplazo en la carga (PB-12)
 *
 * No requieren PostgreSQL: son comprobaciones estáticas sobre `public/` y lógica pura.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const Api = require("../../public/api.js");

const PUBLIC = path.resolve(__dirname, "../../public");
const leer = (archivo: string) => fs.readFileSync(path.join(PUBLIC, archivo), "utf8");

// ------------------------------------------------------------------ cliente de API

test("FE-S8-01 mensajeDe usa el mensaje del servidor solo si es seguro", () => {
  assert.equal(Api.mensajeDe({ mensaje: "La organización debe conservar al menos un administrador activo." }, "x"),
    "La organización debe conservar al menos un administrador activo.");
  assert.equal(Api.mensajeDe({ mensaje: "No tienes permiso para esta acción." }, "x"), "No tienes permiso para esta acción.");
  assert.equal(Api.mensajeDe(null, "genérico"), "genérico");
  assert.equal(Api.mensajeDe({ mensaje: "" }, "genérico"), "genérico");
  assert.equal(Api.mensajeDe({ mensaje: "x".repeat(500) }, "genérico"), "genérico");
  // Si hay ValiaMensajes cargado se descartan trazas; sin él, al menos longitud y vacío.
});

test("FE-S8-02 el token CSRF es opcional: sin token no se inventa cabecera", () => {
  Api.fijarToken(undefined);
  assert.equal(Api.obtenerToken(), null);
  Api.fijarToken("abc123");
  assert.equal(Api.obtenerToken(), "abc123");
  Api.fijarToken(42 as any);
  assert.equal(Api.obtenerToken(), null, "un valor que no es texto se ignora");
  assert.equal(Api.CABECERA, "X-CSRF-Token");
});

test("FE-S8-03 api.js decora fetch una sola vez, reintenta un CSRF_INVALIDO y se carga antes de auth.js", () => {
  const api = leer("api.js");
  assert.match(api, /CSRF_INVALIDO/);
  assert.match(api, /renovarToken/);
  assert.ok(!/__reintento/.test(api));
  assert.match(api, /typeof window !== 'undefined'/, "no debe sustituir fetch al cargarse en Node");
  for (const pagina of ["index.html", "dashboard.html", "revision.html", "bitacora.html", "profile.html", "usuarios.html"]) {
    const html = leer(pagina);
    assert.ok(html.indexOf('src="api.js"') !== -1, `${pagina}: falta api.js`);
    assert.ok(html.indexOf('src="api.js"') < html.indexOf('src="auth.js"'), `${pagina}: api.js debe ir antes de auth.js`);
  }
  assert.match(leer("login.html"), /src="api\.js"/);
  assert.match(leer("app.js"), /ValiaApi\.obtenerToken/, "la carga por XHR también envía el token");
});

// ------------------------------------------------------------------ login (PB-17)

test("FE-S8-04 el login maneja 429 con cuenta regresiva, Retry-After y el caso sin tiempo", () => {
  const js = leer("login.js");
  assert.match(js, /res\.status === 429/);
  assert.match(js, /reintentarEnSegundos/);
  assert.match(js, /Retry-After/);
  assert.match(js, /hasta \$\{BLOQUEO_MAXIMO_MIN\}/, "sin tiempo informado pide esperar unos minutos (hasta 15)");
  assert.match(js, /setInterval/);
  assert.match(js, /btn\.disabled = enviando \|\| bloqueado/, "el botón queda deshabilitado mientras dure el bloqueo");
  assert.match(js, /bloqueadoHasta > Date\.now\(\)\) return/, "Enter no reenvía durante el bloqueo");
  assert.match(leer("login.html"), /id="status"[^>]*role="alert"/, "el aviso es accesible");
  assert.match(leer("css/pages/login.css"), /\.bloqueo-cuenta/);
});

test("FE-S8-05 el login distingue 401 (con intentos restantes), 403 inactivo/sin organización y fallos de red", () => {
  const js = leer("login.js");
  assert.match(js, /intentosRestantes/);
  assert.match(js, /USUARIO_INACTIVO/);
  assert.match(js, /SIN_ORGANIZACION_ACTIVA/);
  assert.match(js, /error instanceof TypeError/);
  assert.match(js, /estado >= 500/);
  assert.ok(!/error\.stack|\.stack/.test(js), "nunca se muestran trazas");
});

// ------------------------------------------------------------------ gestión de usuarios (HU-10)

test("FE-S8-06 usuarios.js usa solo las rutas propuestas y nunca envía un id de organización", () => {
  const js = leer("usuarios.js");
  assert.match(js, /\/api\/organizacion\/usuarios/);
  assert.match(js, /\/api\/organizacion\/roles/);
  assert.match(js, /\/roles`/);
  assert.match(js, /activar/);
  assert.ok(!/organizacionId/.test(js), "la organización activa vive en la sesión del servidor");
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(js), "texto del servidor solo con textContent");
  // Errores que explica el servidor.
  assert.match(js, /ULTIMO_ADMINISTRADOR|mensaje/);
  assert.match(js, /EMAIL_EXISTENTE/);
  assert.match(js, /sinAviso403/);
  // API inexistente → estado vacío acordado; 403 → estado claro.
  assert.match(js, /lista\.status === 404/);
  assert.match(leer("usuarios.html"), /estará disponible cuando Backend publique su API \(Sprint 8\)/);
  assert.match(leer("usuarios.html"), /No tienes permiso para gestionar usuarios/);
});

test("FE-S8-07 la interfaz impide lo evidente, pero valida la clave y los roles", () => {
  const js = leer("usuarios.js");
  assert.match(js, /MIN_CLAVE = 10/);
  assert.match(js, /esUstedMismo/);
  assert.match(js, /unicoAdmin/);
  assert.match(js, /asignable !== false/, "solo se ofrecen roles asignables");
  assert.match(js, /Elige al menos un rol/);
  assert.match(js, /Esta pantalla|Auth\.esAdmin/);
  const html = leer("usuarios.html");
  assert.match(html, /type="password"[^>]*autocomplete="new-password"/);
  assert.match(html, /Al menos 10 caracteres/);
});

test("FE-S8-08 el enlace Usuarios solo se ofrece al administrador", () => {
  for (const pagina of ["index.html", "dashboard.html", "revision.html", "bitacora.html", "profile.html", "usuarios.html"]) {
    assert.match(leer(pagina), /href="usuarios\.html"[^>]*data-solo-admin/, `${pagina}: enlace sin data-solo-admin`);
  }
  assert.match(leer("css/layout.css"), /body:not\(\.rol-admin\) \[data-solo-admin\]/);
  const auth = leer("auth.js");
  assert.match(auth, /classList\.toggle\('rol-admin', esAdmin\(usuario\) && !auditor\)/);
});

test("FE-S8-09 el selector de organización solo aparece con más de una y cambia por la ruta propuesta", () => {
  const auth = leer("auth.js");
  assert.match(auth, /organizaciones\.length < 2\) return/);
  assert.match(auth, /\/api\/auth\/organizacion-activa/);
  assert.match(auth, /role', 'menuitemradio'/);
  assert.match(auth, /res\.status === 404 \|\| res\.status === 405/, "sin ruta el selector se retira");
  assert.match(auth, /textContent = nombreOrganizacion\(org\)/, "los nombres se escriben con textContent");
  // La organización activa solo se envía en el cambio, no como filtro de consultas.
  for (const js of ["dashboard.js", "revision.js", "bitacora.js", "app.js"]) {
    assert.ok(!/organizacionActiva|organizacion-activa/.test(leer(js)), `${js}: no debe mandar la organización activa`);
  }
});

// ------------------------------------------------------------------ PB-13 y CSP

test("FE-S8-10 el aviso de privacidad nombra el servicio externo y no promete lo que no sabemos", () => {
  const html = leer("index.html");
  const m = /id="aviso-privacidad"[\s\S]*?<\/div>/.exec(html);
  assert.ok(m, "falta el bloque #aviso-privacidad");
  const texto = m![0];
  assert.match(texto, /Google Gemini/);
  assert.match(texto, /PDF/);
  assert.match(texto, /únicamente planillas de tu organización/);
  assert.ok(!/entren|entrenamiento|no se usan|no se utilizan|se borran|se eliminan|inmediat|no se almacenan|no se guardan/i.test(texto),
    "no debe afirmar exclusión del entrenamiento ni borrado");
  assert.match(html, /TEXTO PROVISIONAL/, "queda anotado para ajustarlo cuando Seguridad publique el documento");
});

test("FE-S8-11 usuarios.html y las páginas nuevas cumplen las reglas CSP del Sprint 7", () => {
  const html = leer("usuarios.html");
  assert.ok(!/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(html), "recurso externo");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "script en línea");
  assert.ok(!/<style[\s>]/i.test(html) && !/\sstyle\s*=/i.test(html), "estilos en línea");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "manejadores en línea");
  const css = leer("css/pages/usuarios.css");
  assert.ok(!/@import|url\(\s*["']?(?:https?:)?\/\//i.test(css));
  for (const js of ["usuarios.js", "api.js", "login.js", "auth.js"]) {
    const texto = leer(js);
    assert.ok(!/\.setAttribute\(\s*['"]style['"]/.test(texto), `${js}: atributo style generado`);
    if (js !== "auth.js") assert.ok(!/innerHTML/.test(texto), `${js}: innerHTML`);
  }
  // Iconos nuevos en el sprite local.
  assert.match(leer("assets/icons.svg"), /id="usuarios"/);
  // El diálogo respeta movimiento reducido: usa las clases compartidas de components.css/motion.css.
  assert.match(leer("css/motion.css"), /prefers-reduced-motion/);
});

// ------------------------------------------------------------------ deuda del Sprint 7

test("FE-S8-12 el período no indicado solo se marca cuando periodoDetectado es null", () => {
  const js = leer("revision.js");
  assert.match(js, /periodoDetectado === null/);
  assert.match(js, /Período no indicado en el documento/);
  assert.match(js, /se asumió \$\{planilla\.periodo\}/);
  // Planillas antiguas (undefined) y ficha del auditor: se conserva `periodo`.
  assert.ok(!/periodoDetectado == null|periodoDetectado == undefined|!planilla\.periodoDetectado/.test(js),
    "undefined no debe tratarse como 'no indicado'");
  assert.match(js, /Período \$\{planilla\.periodo \|\| 'sin indicar'\}/);
});

test("FE-S8-13 el contador de la bitácora cuadra con el límite y la sesión no deja la revisión vacía", () => {
  const bit = leer("bitacora.js");
  assert.match(bit, /eventos visibles/);
  assert.match(bit, /cambios de estado automáticos/);
  assert.match(bit, /recibidos/);
  const auth = leer("auth.js");
  assert.match(auth, /for \(const paso of \[encaminarPorRol, crearMenuUsuario, avisarCambioOrganizacion\]\)/);
  assert.match(leer("revision.js"), /No pudimos confirmar tu sesión/);
});

test("FE-S8-14 la carga avisa del reemplazo antes de enviar y lo confirma con la bitácora", () => {
  const html = leer("index.html");
  assert.match(html, /id="aviso-reemplazo"/);
  assert.match(html, /id="aviso-reemplazo-texto"/);
  const js = leer("app.js");
  // Misma regla que el backend (buscarPlanillaReemplazable): mismo nombre sin mayúsculas, en revisión.
  assert.match(js, /ESTADOS_REEMPLAZABLES = new Set\(\['pendiente', 'corregida'\]\)/);
  assert.match(js, /toLowerCase\(\) === clave/);
  // Después de la carga solo se afirma el reemplazo si la bitácora tiene PLANILLA_REEMPLAZADA.
  assert.match(js, /=== 'PLANILLA_REEMPLAZADA'/);
  assert.match(js, /confirmarReemplazo\(data\.id\)/);
  assert.match(js, /confirmarReemplazo\(planillaId\)/);
  // Texto del servidor (nombre del archivo) siempre como texto.
  assert.ok(!/innerHTML\s*=\s*`[^`]*nombreArchivo/.test(js));
});
