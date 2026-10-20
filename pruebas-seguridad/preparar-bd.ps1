# Crea la base de datos local de VALIA y carga todos los scripts (solo desarrollo).
# Uso:  powershell -ExecutionPolicy Bypass -File pruebas-seguridad\preparar-bd.ps1
param([string]$ClavePostgres = "postgres")

$psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" | Select-Object -Last 1 -ExpandProperty FullName
if (-not $psql) { Write-Host "No encuentro psql.exe. ¿Terminó de instalarse PostgreSQL?" -ForegroundColor Red; exit 1 }

$env:PGPASSWORD = $ClavePostgres
& $psql -U postgres -h localhost -tAc "select 1" *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "No pude entrar con la clave '$ClavePostgres'. Vuelve a correrlo con tu clave:" -ForegroundColor Red
  Write-Host '  powershell -ExecutionPolicy Bypass -File pruebas-seguridad\preparar-bd.ps1 -ClavePostgres TU_CLAVE'
  exit 1
}

& $psql -U postgres -h localhost -q -c "DO `$`$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='valia_app') THEN CREATE ROLE valia_app LOGIN PASSWORD 'valia_local_123'; END IF; END `$`$;"
$existe = & $psql -U postgres -h localhost -tAc "select 1 from pg_database where datname='valia_db'"
if (-not $existe) { & $psql -U postgres -h localhost -q -c "CREATE DATABASE valia_db OWNER valia_app;" }
& $psql -U postgres -h localhost -d valia_db -q -c "CREATE EXTENSION IF NOT EXISTS pgcrypto; ALTER SCHEMA public OWNER TO valia_app;"

$env:PGPASSWORD = "valia_local_123"
$archivos = (Get-ChildItem database\0*.sql | Sort-Object Name | ForEach-Object FullName) + (Resolve-Path pruebas-seguridad\seed-segunda-organizacion.sql).Path
foreach ($f in $archivos) {
  & $psql -U valia_app -h localhost -d valia_db -q -v ON_ERROR_STOP=1 -f $f *> $null
  if ($LASTEXITCODE -eq 0) { Write-Host "OK   $(Split-Path $f -Leaf)" -ForegroundColor Green }
  else { Write-Host "AVISO $(Split-Path $f -Leaf) (puede que ya existiera)" -ForegroundColor Yellow }
}

# Agrega la conexión al .env si todavía no está
if (-not (Select-String -Path .env -Pattern '^DATABASE_HOST' -Quiet)) {
  Add-Content .env "`nDATABASE_HOST=localhost`nDATABASE_PORT=5432`nDATABASE_NAME=valia_db`nDATABASE_USER=valia_app`nDATABASE_PASSWORD=valia_local_123"
  Write-Host "OK   .env actualizado con la conexión a la base de datos" -ForegroundColor Green
}
Write-Host "`nListo. Ahora corre:  npm run dev" -ForegroundColor Cyan
