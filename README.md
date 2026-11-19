# VALIA — Validación Inteligente Automatizada

Sistema que recibe planillas de empleadores en PDF, Excel o CSV, extrae y normaliza la información, valida los datos, protege su integridad y genera el archivo Excel en formato SIPE. Si la planilla tiene errores, el usuario los corrige en un panel de revisión antes de descargar.

Proyecto del curso Tópicos Especiales I (UTP), Caso #7: Caja de Seguro Social y Empleadores. Grupo 1SF142.

## Contenido

1. [Inicio rápido](#inicio-rápido)
2. [Tecnologías](#tecnologías)
3. [Estructura del proyecto](#estructura-del-proyecto)
4. [Instalación paso a paso](#instalación-paso-a-paso)
5. [Errores comunes](#errores-comunes)
6. [Cómo funciona](#cómo-funciona)
7. [API](#api)
8. [Roles y control de acceso](#roles-y-control-de-acceso)
9. [Pruebas y CI](#pruebas-y-ci)
10. [Seguridad y riesgos conocidos](#seguridad-y-riesgos-conocidos)
11. [Avances logrados](#avances-logrados)
12. [Pendientes conocidos](#pendientes-conocidos)
13. [Trabajo en equipo](#trabajo-en-equipo)
14. [Documentación adicional](#documentación-adicional)

## Inicio rápido

Para quien ya tiene Node.js 20 o superior y PostgreSQL 15 o superior:

```bash
git clone https://gitlab.com/valia-team/VALIA.git
cd VALIA
npm ci
# 1. Crear la base valia_db y el rol valia_app (ver Instalación, pasos 2 y 3)
# 2. Ejecutar las migraciones de database/ como administrador (paso 3)
# 3. Copiar .env.example a .env y completar los valores
npm run db:test             # debe imprimir estados: '5'
npm run dev                 # http://localhost:3000
```

Página de inicio de sesión: `http://localhost:3000/login.html`.

## Tecnologías

| Componente | Tecnología |
|------------|------------|
| Servidor | Node.js (el CI usa la imagen `node:20`), TypeScript ejecutado con `tsx`, Express 5, Multer |
| Base de datos | PostgreSQL 15 o superior (el CI usa 18), esquema `valia` |
| Lectura de PDF y mapeo de columnas | Gemini (`@google/generative-ai`) |
| Lectura y generación de Excel | SheetJS (`xlsx`) |
| Contraseñas y sesiones | `bcryptjs` y cookie `HttpOnly` |
| Frontend | HTML, CSS y JavaScript sin framework |
| CI/CD | GitLab CI |
| Pruebas | `node:test` (vía `tsx --test`), Postman y Burp Suite Community |

## Estructura del proyecto

```text
VALIA/
├── database/                  Migraciones SQL (ver database/README.md)
├── docs/
│   ├── evidencias/            Resultados de pruebas de seguridad (foto de cada review)
│   ├── seguridad/             Informes de seguridad archivados
│   └── sprint6/               Backlog, criterios, guion de demo, dataset y capturas del Sprint 6
├── pruebas-seguridad/         Suites de seguridad, seed de segunda organización e informes S5 y S6
├── public/                    Frontend (login, carga, dashboard, revisión, perfil)
├── src/
│   ├── db/pool.ts             Conexión a PostgreSQL
│   ├── repositories/          Acceso a datos (planillas, eventos, integridad)
│   ├── service/               Lógica: procesamiento, normalización, Gemini, Excel SIPE, autenticación, integridad
│   ├── tests/                 Pruebas automatizadas
│   └── server.ts              API (rutas Express)
├── storage/originales/        Archivos originales cargados (privado, fuera de public/; no se sube a git)
├── .env.example               Plantilla de variables de entorno
├── .gitlab-ci.yml
└── package.json
```

La carpeta `database/` contiene scripts SQL. La carpeta `src/db/` contiene código de conexión. No son lo mismo.

## Instalación paso a paso

### Requisitos

- Node.js 20 o superior
- PostgreSQL 15 o superior, instalado o en Docker (ver [PostgreSQL con Docker](#postgresql-con-docker-opcional))
- DBeaver (opcional, para administrar la base)
- Una API key de Gemini propia (cada integrante usa la suya)

### 1. Clonar e instalar dependencias

```bash
git clone https://gitlab.com/valia-team/VALIA.git
cd VALIA
npm ci
```

### 2. Crear la base de datos y el rol de la aplicación

Con el usuario administrador `postgres` (por ejemplo desde DBeaver):

```sql
CREATE DATABASE valia_db;
-- Conectado a valia_db:
CREATE ROLE valia_app LOGIN PASSWORD 'TU_CLAVE' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
```

La aplicación nunca debe conectarse como `postgres`. El rol debe existir **antes** de ejecutar las migraciones, porque `007` y `008` le asignan permisos.

### 3. Ejecutar las migraciones

Conectado a `valia_db` con el administrador, ejecuta en este orden (es el mismo que usa el CI):

| Orden | Script | Qué hace |
|-------|--------|----------|
| 1 | `database/001_schema.sql` | Esquema `valia`, tablas, índices y restricciones |
| 2 | `database/002_catalogos.sql` | Estados de planilla y roles |
| 3 | `database/003_seed_dev.sql` | Datos de prueba (solo desarrollo) |
| 4 | `database/006_integridad.sql` | Estado de integridad SHA-256 de cada planilla |
| 5 | `database/007_trazabilidad.sql` | Estructuras de auditoría y eventos |
| 6 | `database/008_seguridad_bitacora.sql` | Restringe a `valia_app` la bitácora a SELECT e INSERT |
| 7 | `database/009_bitacora_integra.sql` | Los eventos sobreviven al borrar una planilla; el trigger rechaza UPDATE y DELETE en la bitácora (Sprint 7) |
| 8 | `database/010_seguridad_usuarios.sql` | Organización activa en la sesión, intentos de acceso persistentes y eventos sospechosos de solo inserción (Sprint 8) |

`004_queries_dev.sql` (consultas de comprobación) y `005_dev_login.sql` (restablece la credencial local) son opcionales y no se aplican en el CI.

Las migraciones 008, 009 y 010 debe ejecutarlas un administrador distinto del usuario de la aplicación. En Windows, si tu base ya existía antes de 007 y 008, `pruebas-seguridad/aplicar-permisos-sprint6.ps1` las aplica con respaldo previo.

**Si tu base es de antes del Sprint 7**, solo te falta la `009`: ejecútala con el administrador. No vuelvas a ejecutar la `007` después de la `009`, porque restauraría el borrado en cascada de los eventos. Detalle en `database/README.md` y `docs/sprint7/BACKEND-S7.md`.

Datos de prueba del seed:

- Organización: Tecnología Istmeña, S.A. con el usuario Carlos Martínez (`carlos@tecnologiaistmena.com`), rol `ELABORADOR_EMPRESA`.
- Para las pruebas de aislamiento entre organizaciones, `pruebas-seguridad/seed-segunda-organizacion.sql` crea una segunda organización con el usuario `ana@otraempresa.com`.
- Para probar el rol auditor (`/api/auditoria`, Sprint 7), `pruebas-seguridad/seed-auditor.sql` crea la organización «CSS - Auditoría (pruebas)» con el usuario `auditor@css-pruebas.test`, rol `AUDITOR_CSS`.
- Los dos scripts de `pruebas-seguridad/` se ejecutan como `valia_app`, después de las migraciones, y se pueden repetir sin duplicar datos. El CI los carga en ese orden.
- Contraseña de desarrollo de los tres: `Valia123!`. No debe existir fuera de desarrollo.
- El seed no crea planillas: se generan desde la interfaz o la API.

### 4. Configurar las variables de entorno

```bash
cp .env.example .env
```

En PowerShell: `Copy-Item .env.example .env`

| Variable | Obligatoria | Descripción |
|----------|-------------|-------------|
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD` | Sí | Conexión a PostgreSQL con el rol `valia_app` |
| `GEMINI_API_KEY` | Sí | Clave propia de Gemini |
| `PORT` | No | Puerto del servidor (3000 por defecto) |
| `GEMINI_MODEL` | No | Modelo de Gemini |
| `GEMINI_PRESUPUESTO_MS`, `GEMINI_ESPERA_BASE_MS` | No | Tiempo total y espera base de reintentos hacia Gemini |
| `STORAGE_DIR` | No | Carpeta base de los originales (`storage` por defecto) |
| `NODE_ENV` | No | Con `production`, la cookie de sesión se marca `Secure` (requiere HTTPS) |

### 5. Verificar y levantar

```bash
npm run db:test      # debe imprimir base: 'valia_db' y estados: '5'
npm run dev          # http://localhost:3000
```

Puedes comprobar cada capa por separado: `http://localhost:3000/test` (API), `http://localhost:3000/api/health/db` (PostgreSQL) y DBeaver (tablas de usuarios, planillas, sesiones y eventos).

### PostgreSQL con Docker (opcional)

Alternativa a instalar PostgreSQL: sustituye los pasos 2 y 3. Sirve igual en PowerShell, CMD o Git Bash, y no hace falta tener `psql` instalado. Requiere Docker Desktop abierto. Ejecuta los comandos desde la carpeta `VALIA/`.

1. Crear el contenedor con PostgreSQL 18 (la versión del CI) y un volumen para conservar los datos. `TU_CLAVE_ADMIN` es la contraseña del administrador `postgres`, que eliges tú:

   ```bash
   docker run -d --name valia-pg -e POSTGRES_PASSWORD=TU_CLAVE_ADMIN -p 5432:5432 -v valia-pgdata:/var/lib/postgresql postgres:18
   ```

2. Crear la base y el rol de la aplicación. `TU_CLAVE` es la misma que pondrás en `DATABASE_PASSWORD` del `.env`:

   ```bash
   docker exec valia-pg psql -U postgres -c "CREATE DATABASE valia_db;"
   docker exec valia-pg psql -U postgres -d valia_db -c "CREATE ROLE valia_app LOGIN PASSWORD 'TU_CLAVE' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;"
   ```

3. Copiar los scripts al contenedor y ejecutar las migraciones con el administrador, en el orden del paso 3 (las rutas `tmp/valia/...` van sin `/` inicial a propósito, para que Git Bash no las transforme):

   ```bash
   docker cp database valia-pg:tmp/valia
   docker cp pruebas-seguridad valia-pg:tmp/valia/pruebas-seguridad
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/001_schema.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/002_catalogos.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/003_seed_dev.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/006_integridad.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/007_trazabilidad.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/008_seguridad_bitacora.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U postgres -d valia_db -f tmp/valia/009_bitacora_integra.sql
   ```

   Los `NOTICE: ... does not exist, skipping` de la `007` y la `009` son normales en una base nueva. Si más adelante vuelves a copiar los scripts (por ejemplo, para una migración nueva), borra antes la copia vieja con `docker exec valia-pg rm -rf tmp/valia`; si no, `docker cp` los mete en una subcarpeta.

4. Cargar los datos de prueba como `valia_app` (opcional, para las pruebas de aislamiento y del auditor):

   ```bash
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U valia_app -d valia_db -f tmp/valia/pruebas-seguridad/seed-segunda-organizacion.sql
   docker exec valia-pg psql -X -v ON_ERROR_STOP=1 -U valia_app -d valia_db -f tmp/valia/pruebas-seguridad/seed-auditor.sql
   ```

5. Seguir con el paso 4 (`.env` con `DATABASE_HOST=localhost` y `DATABASE_PORT=5432`) y el paso 5.

Uso diario: `docker start valia-pg` para encenderlo y `docker stop valia-pg` para apagarlo; los datos quedan en el volumen `valia-pgdata`. Para una consola SQL: `docker exec -it valia-pg psql -U postgres -d valia_db`. Si ya tienes PostgreSQL instalado y usando el puerto 5432, cambia el primer número de `-p` (por ejemplo `-p 5433:5432`) y pon ese puerto en `DATABASE_PORT`.

## Errores comunes

| Error | Causa y solución |
|-------|------------------|
| `no existe la relación «estados_planilla»` (42P01) | Toda consulta debe usar el esquema: `valia.estados_planilla`. Revisa también que `DATABASE_NAME` sea `valia_db`. |
| `password authentication failed for user "valia_app"` | La clave del `.env` no coincide con la del `CREATE ROLE`, o el rol no existe. |
| `permission denied for schema valia` o `for table ...` | Las migraciones 007 y 008 no se ejecutaron, o se ejecutaron en otra base. |
| `role "valia_app" does not exist` al correr una migración | Crea el rol (paso 2) antes de las migraciones. |
| `database "valia" does not exist` | El `.env` apunta a otra base. Debe ser `valia_db`. |
| `No se encontró GEMINI_API_KEY` | Falta la clave en el `.env`. |
| `503` al procesar un PDF o mapear columnas | Alta demanda del servicio de Gemini. Reintenta en un minuto (la API envía `Retry-After`). |
| El volcado de DBeaver queda vacío o ilegible | Para compartir la base se usan los scripts de `database/`. Si exportas, elige formato Plain. |

## Cómo funciona

```text
Archivo -> Detección de formato -> Extractor -> Gemini -> Normalizador -> Validador
                                                                        |
                                                      +-----------------+-----------------+
                                                      |                                   |
                                                Sin errores                          Con errores
                                                      |                                   |
                                           Descarga inmediata                  Panel de revisión
                                           del Excel SIPE                      (corregir y guardar)
                                                                                          |
                                                                                 Marcar como corregida
                                                                                          |
                                                                                    Descargar Excel
```

- Los PDF se leen con Gemini. En Excel y CSV, Gemini solo mapea los encabezados y SheetJS lee los datos.
- Cada planilla recibe un UUID, pertenece a una **organización** y se guarda en PostgreSQL. El original se guarda en `storage/originales/`.
- Los errores de formato bloquean la descarga. Las anomalías de cuotas (S.S. 9.75 % y S.E. 1.25 %) también se informan y se muestran en la hoja "Validación CSS" del Excel.
- Si se sube un archivo con el mismo nombre que una planilla pendiente o corregida de la organización, la versión nueva la reemplaza.

### Estados de una planilla

| Estado | Significado |
|--------|-------------|
| `RECIBIDA` | Archivo recibido |
| `PENDIENTE` | Tiene errores o anomalías y requiere corrección |
| `CORREGIDA` | El usuario corrigió los datos |
| `RECHAZADA` | No puede continuar con el procesamiento |
| `COMPLETADA` | Flujo terminado; queda de solo lectura |

### Integridad (HU-08)

Al recibir una planilla se calcula la huella SHA-256 del archivo original y se guarda. En cada consulta se vuelve a calcular y se compara. Si no coincide, la planilla se marca `ALTERADA`: no se puede editar, marcar como corregida ni descargar (respuesta `409`), y la interfaz muestra un aviso rojo. Si coincide, muestra "Integridad verificada".

### Trazabilidad (HU-09)

Cada acción relevante se registra en `valia.eventos_planilla` con usuario, organización y fecha: `PLANILLA_CARGADA`, `PLANILLA_REEMPLAZADA`, `CAMPO_CORREGIDO`, `PLANILLA_CORREGIDA` y `ARCHIVO_DESCARGADO`. El rol de la aplicación solo puede insertar y leer en esa tabla. La vista de actividad de cada planilla muestra el historial.

## API

Todas las rutas `/api/planillas` requieren sesión (`401` sin sesión, `403` sin permisos).

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/test` | Comprueba que la API responde |
| GET | `/api/health/db` | Comprueba que PostgreSQL responde |
| POST | `/api/auth/login` | Inicia sesión y crea una cookie `HttpOnly` (`429` tras demasiados intentos) |
| POST | `/api/auth/logout` | Revoca la sesión actual |
| GET | `/api/auth/me` | Usuario, organización y roles de la sesión |
| POST | `/api/planillas` | Sube y procesa una planilla (campo `archivo`, `multipart/form-data`) |
| GET | `/api/planillas` | Lista las planillas de la organización |
| GET | `/api/planillas/:id` | Detalle de una planilla |
| GET | `/api/planillas/:id/eventos` | Historial de eventos de la planilla |
| PATCH | `/api/planillas/:id/empleados/:indice` | Corrige un campo de un empleado (`campo` y `valor` en el cuerpo JSON) |
| POST | `/api/planillas/:id/marcar-corregida` | Revalida y marca la planilla como corregida |
| GET | `/api/planillas/:id/descargar` | Descarga el Excel SIPE |
| DELETE | `/api/planillas/:id` | Elimina la planilla |

Formatos admitidos: PDF, CSV, XLS y XLSX, hasta 15 MB. El tipo de archivo se valida también por su contenido real, no solo por el tipo declarado.

```bash
curl -X POST http://localhost:3000/api/planillas -b cookies.txt -F "archivo=@planilla.xlsx"
```

Sin errores, la respuesta es el archivo Excel. Con errores, la respuesta es `422` con el `id` de la planilla para revisarla.

## Roles y control de acceso

| Rol | Estado |
|-----|--------|
| `ELABORADOR_EMPRESA` | Activo: carga, consulta y corrige planillas de su organización |
| `ADMIN_EMPRESA` | Activo: mismos permisos sobre planillas; gestión de usuarios pendiente |
| `OPERADOR_CSS`, `AUDITOR_CSS`, `ADMIN_SEGURIDAD_CSS` | Definidos en el catálogo; todavía sin endpoints propios |

Un usuario solo ve y modifica planillas de su organización. Las pruebas de seguridad comprueban que otra organización no pueda consultar, editar ni descargar planillas ajenas.

## Pruebas y CI

```bash
npm test           # pruebas unitarias y de integración ligera (src/tests/)
npm run build      # compilación TypeScript
npm run db:test    # conexión a PostgreSQL
```

El pipeline de GitLab (`.gitlab-ci.yml`) tiene dos etapas:

1. `build_project`: `npm ci` y `npm run build`.
2. `test_project`: levanta PostgreSQL 18 como servicio, crea `valia_app`, aplica las migraciones como administrador, ejecuta `npm test` y `npm run db:test`, arranca el servidor y corre `pruebas-seguridad/pruebas-sprint6.mjs`. Guarda los resultados como artefactos durante 14 días.

Pruebas de seguridad (con el servidor local levantado y el seed de la segunda organización aplicado):

```bash
node pruebas-seguridad/pruebas-sprint6.mjs
```

La suite del Sprint 5 (`pruebas-sprint5.mjs`, con los archivos de ataque de `generar-pruebas.mjs`) cubre sanitización e integridad y todavía no corre en el CI. Los detalles están en los informes de `pruebas-seguridad/`. Los resultados regenerados se escriben en `pruebas-seguridad/` pero no se suben a git; la copia de cada review se guarda en `docs/evidencias/`.

## Seguridad y riesgos conocidos

Controles implementados:

- Contraseñas con bcrypt; sesiones con token cuyo hash (no el valor) se guarda en la base.
- Autenticación y aislamiento por organización en todas las rutas de planillas; identificadores validados como UUID.
- Sanitización de campos editables, límite de tamaño y validación del tipo de archivo por contenido.
- Neutralización de inyección de fórmulas en el Excel generado.
- Originales en almacenamiento privado, con verificación SHA-256 y bloqueo de operaciones si están alterados.
- Bitácora con permisos restringidos para el rol de la aplicación (migración 008).
- Mensajes de error sin detalles internos.
- Cabeceras HTTP de seguridad escritas a mano (`src/service/cabecerasSeguridad.ts`): CSP estricta sin `unsafe-inline` ni `unsafe-eval`, `nosniff`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, `Permissions-Policy` y HSTS solo en producción o con HTTPS. CSRF queda pendiente para después del Sprint Review del 19-nov.
- Gemini recibe solo encabezados de CSV/Excel, con cédulas y números largos enmascarados (`src/service/enmascarado.ts`).
- Limpieza segura (`npm run limpieza`, dry-run por defecto; `-- --aplicar` borra): solo originales huérfanos viejos (`ORIGINALES_HUERFANOS_DIAS`, 7) e `intentos_login` antiguos (`INTENTOS_LOGIN_DIAS`, 7); nunca originales con planilla ni la bitácora. El servidor la corre sola cada 24 h (en modo informe salvo `LIMPIEZA_APLICAR=true`; `MANTENIMIENTO=off` la apaga).

Riesgos conocidos, todavía abiertos:

- **Bitácora no inmutable de forma absoluta:** el `ON DELETE CASCADE` de las planillas puede borrar sus eventos al eliminar o reemplazar una planilla.
- **Privacidad con Gemini:** el contenido de los PDF (cédulas, seguro social) se envía a un servicio externo. Usa solo datos sintéticos en desarrollo.
- **Límite de intentos de login** guardado en memoria: se reinicia con el servidor y depende de la IP del cliente.
- **Retención parcial:** solo se limpian huérfanos e intentos de login; los originales de planillas y la bitácora se conservan sin límite (decisión pendiente del autor).
- **PDF a Gemini sin enmascarar:** el PDF viaja completo porque la cédula y el seguro social son lo que se extrae.
- **Verificación de integridad en cada consulta:** lee el archivo físico; vigilar el rendimiento si crece el volumen.
- Permisos amplios de `valia_app` sobre las demás tablas (la restricción fuerte solo cubre la bitácora).

Reglas del equipo:

- No subas `.env`, claves ni contraseñas reales. Una clave de Gemini se expuso en el pasado: cada integrante usa la suya y se revoca la que se filtre.
- Usa solo datos de prueba.
- El usuario del seed tiene una contraseña conocida y no debe existir en producción.

## Avances logrados

| Sprint | Resultado |
|--------|-----------|
| S0 | Alcance, historias de usuario, Product Backlog, roles y herramientas |
| S1 | Repositorio en GitLab, estructura TypeScript, Postman, Burp Suite y GitLab CI básico |
| S2 | Recepción de planillas (PB-01 / HU-01) con interfaz de carga |
| S3 | Extracción con IA para CSV, XLS, XLSX y PDF; normalización; panel de revisión con "Editar planilla" |
| S4 | Autenticación, organizaciones, roles y sesiones; PostgreSQL; "Mis planillas"; dashboard con indicadores y filtros (HU-05 y HU-07) |
| S5 | Sanitización (HU-06) e integridad SHA-256 (HU-08); migración 006; originales en almacenamiento privado; bloqueo `409` de descarga |
| S6 | Trazabilidad (PB-08); migraciones 007 y 008; CI con PostgreSQL y pruebas de seguridad; Review #2 |

Mejoras de interfaz acumuladas:

- Encabezado reorganizado en pantallas autenticadas, con menú de usuario, **Mi perfil** y **Cerrar sesión**.
- Pantalla `profile.html` con nombre, correo, organización y roles (los datos salen de `/api/auth/me`).
- Dashboard con resumen de Total, Pendientes, Corregidas y Completadas, buscador, filtros con contadores, estado vacío diferenciado y botón de eliminar con icono.
- Una sola acción primaria de nueva carga (`+ Nueva carga` en el encabezado); "Planillas procesadas" pasó a llamarse **Mis planillas**.
- Aviso de planillas que requieren atención y filtro de rechazadas, que muestran `Ver detalle` en lugar de descarga.
- Una sesión expirada redirige al login con mensaje y regresa a la pantalla anterior; un `403` muestra un aviso sin cerrar la sesión.
- Avisos de integridad verificada o alteración detectada, y vista de actividad con el historial de la planilla.

## Pendientes conocidos

- Rol de auditor de la CSS: HU-08 habla de un auditor, pero hoy solo dos roles de empresa acceden a las planillas.
- Registrar en la bitácora el borrado de planillas y la descarga de la carga inicial; evitar que el borrado en cascada elimine eventos.
- Reemplazo de planillas: guardar la versión nueva antes de eliminar la anterior.
- Control de versiones de migraciones (hoy el orden vive en este README y en el CI) y permisos mínimos por tabla.
- Mover la lógica de `server.ts` a servicios y unificar el límite de tamaño entre frontend (5 MB) y backend (15 MB).
- Gestión de usuarios para el administrador de cada empresa y selector de organización activa.
- Política de retención de datos y archivos; manual de usuario; indicadores cuantitativos (LOC, edad de defectos y tiempos de respuesta).
- Integrar la suite de seguridad del Sprint 5 al CI y consolidar los informes de seguridad en un solo documento.

## Trabajo en equipo

- No se trabaja directamente en `main`. Cada cambio va en una rama `<tipo>/<descripcion>` (`feature`, `fix`, `chore`, `docs`, `seguridad`) y se integra por merge request.
- Espera a que el pipeline del merge request esté en verde antes de fusionar. Si borras la rama al fusionar muy pronto, el pipeline en curso falla porque ya no encuentra la rama.
- Si cambias el esquema, agrega una migración nueva en `database/` con el siguiente número (`009_...`) y súmala al orden del CI. No modifiques las migraciones ya compartidas.
- Cada integrante tiene su propia base local y su propia API key de Gemini.
- El Sprint Backlog vive en Trello.

## Documentación adicional

- `database/README.md`: migraciones, permisos y reglas del esquema.
- `pruebas-seguridad/INFORME-SEGURIDAD-SPRINT5.md` y `INFORME-SEGURIDAD-SPRINT6.md`: hallazgos, casos y evidencias de seguridad.
- `docs/seguridad/INFORME-SEGURIDAD-SPRINT3.md`: informe archivado del Sprint 3.
- `docs/sprint6/`: backlog, criterios de aceptación, guion de demo, dataset de demostración y capturas del Sprint 6.
- `docs/evidencias/`: resultados de las suites de seguridad de los Sprints 5 y 6.
