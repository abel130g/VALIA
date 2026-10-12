# VALIA

Sistema que recibe planillas de empleados en PDF, Excel o CSV, extrae y normaliza la información, valida los datos y genera el archivo Excel en formato SIPE. Si la planilla tiene errores, el usuario los corrige en un panel de revisión antes de descargar.

## Contenido

1. [Inicio rápido](#inicio-rápido)
2. [Tecnologías](#tecnologías)
3. [Estructura del proyecto](#estructura-del-proyecto)
4. [Instalación paso a paso](#instalación-paso-a-paso)
5. [Errores comunes](#errores-comunes)
6. [Cómo funciona](#cómo-funciona)
7. [API](#api)
8. [Base de datos](#base-de-datos)
9. [Trabajo en equipo](#trabajo-en-equipo)
10. [Seguridad](#seguridad)
11. [Estado actual y pendientes](#estado-actual-y-pendientes)

## Inicio rápido

Para quien ya tiene instalados Node.js 22 y PostgreSQL:

```bash
git clone <url-del-repositorio>
cd VALIA-seguridad
npm install
# 1. Crear la base valia_db y ejecutar database/001, 002 y 003 (ver Instalación)
# 2. Crear el usuario valia_app (ver Instalación)
# 3. Copiar .env.example a .env y completar los valores
npm run db:test             # debe imprimir estados: '5'
npm run dev                 # http://localhost:3000
```

## Tecnologías

| Componente | Tecnología |
|------------|------------|
| Servidor | Node.js 22, TypeScript (ejecutado con `tsx`), Express, Multer |
| Base de datos | PostgreSQL 15 o superior, esquema `valia` |
| Lectura de PDF y mapeo de columnas | Gemini |
| Lectura y generación de Excel | SheetJS |
| Frontend | HTML, CSS y JavaScript sin framework |

## Estructura del proyecto

```text
VALIA-seguridad/
├── database/                  Scripts SQL (se ejecutan una sola vez por integrante)
│   ├── 001_schema.sql         Tablas, índices y restricciones
│   ├── 002_catalogos.sql      Estados de planilla y roles
│   ├── 003_seed_dev.sql       Datos de prueba
│   ├── 004_queries_dev.sql    Consultas de comprobación
│   ├── 005_dev_login.sql      Restablece la credencial local de desarrollo
│   └── README.md
├── public/                    Frontend
│   ├── assets/
│   ├── index.html             Carga de planillas
│   ├── app.js
│   ├── dashboard.html         Listado de planillas
│   ├── dashboard.js
│   ├── revision.html          Corrección de errores
│   ├── revision.js
│   └── styles.css
├── src/
│   ├── db/
│   │   └── pool.ts            Conexión a PostgreSQL
│   ├── repositories/
│   │   ├── planillaRepository.ts       Operaciones SQL de bajo nivel
│   │   ├── planillaAppRepository.ts    Lectura/edición del modelo usado por la interfaz
│   │   └── persistenciaplanilla.ts     Persistencia inicial de planillas
│   ├── service/
│   │   ├── planillaService.ts          Orquesta el procesamiento por formato
│   │   ├── detectorFormato.ts
│   │   ├── extractor.ts                Lectura de Excel, CSV y PDF
│   │   ├── geminiMapper.ts             Integración con Gemini
│   │   ├── normalizador.ts             Normalización y validación
│   │   ├── calculosCSS.ts              Verificación de cuotas
│   │   ├── generarexcel.ts             Excel SIPE
│   │   ├── almacen.ts                  Tipos/compatibilidad del modelo de planilla
│   │   └── errores.ts
│   ├── tests/
│   └── server.ts              API
├── postman/                   Colección de pruebas
├── uploads/                   Carpeta heredada/temporal; PostgreSQL es la persistencia principal
├── .env                       Variables locales (no se sube a git)
├── .env.example               Plantilla de variables
├── .gitlab-ci.yml
└── package.json
```

La carpeta `database/` contiene scripts SQL. La carpeta `src/db/` contiene código de conexión. No son lo mismo.

## Instalación paso a paso

### Requisitos

- Node.js 22 o superior
- PostgreSQL 15 o superior
- DBeaver (opcional, para administrar la base)
- Una API key de Gemini propia

### 1. Clonar e instalar dependencias

```bash
git clone <url-del-repositorio>
cd VALIA-seguridad
npm install
```

### 2. Crear la base de datos

Con el usuario `postgres` (por ejemplo desde DBeaver):

1. Crea la base de datos `valia_db`.
2. Conectado a `valia_db`, ejecuta en este orden:

| Orden | Script | Qué hace |
|-------|--------|----------|
| 1 | `database/001_schema.sql` | Crea el esquema `valia` con sus tablas |
| 2 | `database/002_catalogos.sql` | Carga los estados de planilla y los roles |
| 3 | `database/003_seed_dev.sql` | Carga datos de prueba |

`database/004_queries_dev.sql` contiene consultas para comprobar que todo quedó bien.

Datos de prueba que crea el seed:

- Organización: Tecnología Istmeña, S.A.
- Usuario: Carlos Martínez (`carlos@tecnologiaistmena.com`), contraseña de desarrollo `Valia123!`
- Rol: `ELABORADOR_EMPRESA`
El seed no crea planillas: las planillas de prueba se generan usando la interfaz o la API.

> Si ya habías creado manualmente a Carlos con `HASH_TEMPORAL_PRUEBA`, ejecuta también `database/005_dev_login.sql` para asignarle el hash bcrypt de la contraseña `Valia123!`.

### 3. Crear el usuario de la aplicación

La aplicación no debe conectarse como `postgres`. Conectado a `valia_db` con el usuario `postgres`, ejecuta (cambia `TU_CLAVE`):

```sql
CREATE USER valia_app WITH PASSWORD 'TU_CLAVE';
GRANT CONNECT ON DATABASE valia_db TO valia_app;
GRANT USAGE ON SCHEMA valia TO valia_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA valia TO valia_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA valia
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO valia_app;
REVOKE UPDATE, DELETE ON valia.eventos_planilla FROM valia_app;
```

### 4. Configurar las variables de entorno

```bash
cp .env.example .env
```

En PowerShell: `Copy-Item .env.example .env`

Contenido del `.env`:

```env
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=valia_db
DATABASE_USER=valia_app
DATABASE_PASSWORD=TU_CLAVE

GEMINI_API_KEY=tu_api_key
```

Variables opcionales: `PORT` (por defecto 3000), `GEMINI_MODEL`, `GEMINI_PRESUPUESTO_MS` y `GEMINI_ESPERA_BASE_MS`.

### 5. Verificar la conexión

```bash
npm run db:test
```

Debe imprimir `base: 'valia_db'` y `estados: '5'`. También puedes probar `GET /api/health/db` con el servidor levantado.

También puedes comprobar cada capa por separado:

- **DBeaver**: verifica directamente que PostgreSQL tenga usuarios, organizaciones, planillas y sesiones.
- **`npx tsx src/test-db.ts`**: verifica que el backend pueda conectarse usando el `.env`.
- **Postman/navegador**: verifica el flujo completo API → autenticación → PostgreSQL.

Credencial local de desarrollo:

```text
Correo: carlos@tecnologiaistmena.com
Contraseña: Valia123!
```

### 6. Levantar el servidor

```bash
npm run dev
```

Abre `http://localhost:3000/test` para comprobar que la API responde, `http://localhost:3000/api/health/db` para comprobar PostgreSQL y `http://localhost:3000/login.html` para iniciar sesión.

## Errores comunes

| Error | Causa y solución |
|-------|------------------|
| `no existe la relación «estados_planilla»` (42P01) | Toda consulta debe usar el esquema: `valia.estados_planilla`, no solo `estados_planilla`. Revisa también que `DATABASE_NAME` sea `valia_db` y que hayas guardado el archivo (Ctrl+S). |
| `password authentication failed for user "valia_app"` | La clave del `.env` no coincide con la del `CREATE USER`, o el usuario no existe (paso 3). |
| `permission denied for schema valia` o `for table ...` | Faltan los `GRANT` del paso 3, o se ejecutaron en otra base. Deben ejecutarse conectado a `valia_db`. |
| `database "valia" does not exist` | El `.env` apunta a una base con otro nombre. Debe ser `valia_db`. |
| `No se encontró GEMINI_API_KEY` | Falta la clave en el `.env`. |
| El volcado de DBeaver queda vacío o ilegible | Para compartir la base se usan los scripts de `database/`. Si exportas, elige formato Plain, no Custom. |

## Cómo funciona

```text
Archivo -> Extractor -> Gemini -> Normalizador -> Validador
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
- Cada planilla recibe un UUID y se persiste en PostgreSQL. El historial, detalle, edición y eliminación consultan la base como fuente principal.
- Los errores de formato bloquean la descarga. Las anomalías de cuotas (S.S. 9.75 % y S.E. 1.25 %) no la bloquean y se informan en la hoja "Validación CSS" del Excel.

### Estados de una planilla

| Estado | Significado |
|--------|-------------|
| `RECIBIDA` | Archivo recibido |
| `PENDIENTE` | Tiene errores y requiere corrección |
| `CORREGIDA` | El usuario corrigió los datos |
| `RECHAZADA` | No puede continuar con el procesamiento |
| `COMPLETADA` | Flujo terminado sin errores pendientes |

## API

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/test` | Comprueba que la API responde |
| GET | `/api/health/db` | Comprueba que PostgreSQL responde |
| POST | `/api/auth/login` | Inicia sesión y crea una cookie HttpOnly |
| POST | `/api/auth/logout` | Revoca la sesión actual |
| GET | `/api/auth/me` | Devuelve el usuario, organización y roles de la sesión |
| POST | `/api/planillas` | Sube y procesa una planilla (campo `archivo`, `multipart/form-data`) |
| GET | `/api/planillas` | Lista las planillas |
| GET | `/api/planillas/:id` | Detalle de una planilla |
| PATCH | `/api/planillas/:id/empleados/:indice` | Corrige un campo de un empleado (`campo` y `valor` en el cuerpo JSON) |
| POST | `/api/planillas/:id/marcar-corregida` | Revalida y marca la planilla como corregida |
| GET | `/api/planillas/:id/descargar` | Descarga el Excel SIPE |
| DELETE | `/api/planillas/:id` | Elimina la planilla |

Formatos admitidos: PDF, CSV, XLS y XLSX, hasta 15 MB.

```bash
curl -X POST http://localhost:3000/api/planillas -F "archivo=@planilla.xlsx"
```

Sin errores, la respuesta es el archivo Excel. Con errores, la respuesta es `422` con el `id` de la planilla para revisarla. Las pruebas automatizadas del proyecto se encuentran en `src/tests/`.

## Base de datos

Esquema `valia`:

| Tabla | Contenido |
|-------|-----------|
| `planillas` | Una por archivo cargado, con su estado y su organización |
| `registros_planilla` | Una fila por empleado (`datos_normalizados` en JSON) |
| `datos_patronales_reportados` | Datos de la empresa que reporta el archivo |
| `resultado_planilla` | Resumen de cada versión procesada |
| `eventos_planilla` | Bitácora de cambios de estado (la aplicación solo puede insertar) |
| `estados_planilla` | Catálogo de estados |
| `usuarios`, `organizaciones`, `usuario_organizacion`, `usuario_organizacion_rol`, `roles`, `sesiones` | Base para el inicio de sesión |

Toda consulta debe usar el prefijo del esquema (`valia.<tabla>`).

La aplicación se conecta con el usuario `valia_app`, que no es administrador.

## Trabajo en equipo

- No se trabaja directamente en `main`. Cada cambio va en una rama `feature/<descripcion>`.
- Se integra mediante merge request.
- Si cambias el esquema, agrega un script nuevo en `database/` con el siguiente número disponible (`006_...` en adelante). No modifiques los anteriores ya compartidos.
- Cada integrante tiene su propia base local y su propia API key de Gemini.

## Seguridad

- No subas el `.env` ni la carpeta `uploads/`: contienen claves y datos personales de empleados (cédulas, seguro social).
- Usa solo datos de prueba en desarrollo.
- El usuario del seed tiene una contraseña conocida (`Valia123!`). No debe existir en producción.
- Nunca subas contraseñas reales, tokens ni secretos al repositorio.

## Estado actual y pendientes

Funciona: carga y procesamiento, validación, autenticación, sesiones, guardado en PostgreSQL, historial desde PostgreSQL, detalle, corrección, cambios de estado, eliminación y descarga del Excel. PostgreSQL es la fuente persistente principal de las planillas.

Pendiente:

- Ampliar pruebas automatizadas de autenticación, sesiones y control de acceso por organización.
- Gestión de usuarios para el administrador de cada empresa.
- Selector de organización activa para usuarios que pertenezcan a más de una organización.
- Completar la estrategia de migración/eliminación del almacenamiento JSON heredado si todavía existen datos antiguos en `uploads/`.