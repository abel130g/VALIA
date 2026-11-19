import type { NextFunction, Request, Response } from "express";

// PB-13, fase 4: cabeceras HTTP de seguridad escritas a mano (sin helmet).
//
// La política se ajustó a lo que el frontend de public/ usa HOY (revisado el 18-nov-2026):
//   - todos los scripts son archivos externos de este mismo origen (ningún <script> inline,
//     ningún onclick=; los handlers se asignan desde JS);
//   - todas las hojas de estilo son archivos propios y los estilos dinámicos se hacen con
//     la API CSSOM (element.style.x = …), que la CSP permite sin 'unsafe-inline';
//   - las fuentes (Geist) están en public/assets/fonts: no hay Google Fonts;
//   - las imágenes son SVG del mismo origen; no hay recursos de terceros.
// Por eso la CSP es estricta y NO lleva excepciones. Si el frontend añade algo de lo
// anterior (un <style> inline, un dominio de fuentes, una imagen data:), hay que ampliar
// la directiva correspondiente aquí y anotarlo como deuda para Frontend.

export const POLITICA_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=()";

/** HSTS solo con HTTPS real o en producción: sobre http://localhost el navegador lo ignora o lo recuerda mal. */
function hayHttps(req: Request): boolean {
  return process.env.NODE_ENV === "production" || req.secure;
}

export function cabecerasSeguridad(req: Request, res: Response, next: NextFunction): void {
  const https = hayHttps(req);
  res.setHeader("Content-Security-Policy", https ? `${POLITICA_CSP}; upgrade-insecure-requests` : POLITICA_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY"); // refuerzo de frame-ancestors para navegadores viejos
  res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (https) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
}
