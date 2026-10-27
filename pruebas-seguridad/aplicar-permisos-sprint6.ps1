# Ejecutar desde la raíz del proyecto. La clave de postgres no se muestra ni guarda.
param([string]$Administrador = 'postgres')
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $raiz
$claveSegura = $null
$puntero = [IntPtr]::Zero
$pgAnterior = [Environment]::GetEnvironmentVariable('PGPASSWORD', 'Process')
try {
    if ($Administrador -eq 'valia_app') { throw 'Usa una cuenta administrativa distinta de valia_app.' }
    $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
    if (-not $psql) { throw 'No se encontró psql de PostgreSQL.' }
    $pgDump = Join-Path (Split-Path -Parent $psql) 'pg_dump.exe'
    $salida = & node -e "require('dotenv').config({quiet:true}); process.stdout.write(JSON.stringify({host:process.env.DATABASE_HOST,port:process.env.DATABASE_PORT,db:process.env.DATABASE_NAME}));"
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer la configuración local.' }
    $config = $salida | ConvertFrom-Json
    if ($config.host -notin @('localhost','127.0.0.1','::1')) { throw 'Este comando solo aplica a PostgreSQL local.' }
    if (-not $config.db -or -not $config.port) { throw 'Falta la conexión local en .env.' }
    $claveSegura = Read-Host "Contraseña local de $Administrador (no se mostrará)" -AsSecureString
    $puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($claveSegura)
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero)
    $conexion = @('-h', $config.host, '-p', $config.port, '-U', $Administrador, '-d', $config.db)
    & $psql @conexion -X -v ON_ERROR_STOP=1 -q -c 'SELECT 1;' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo conectar con la cuenta administrativa; no se aplicó ningún cambio.' }
    $carpeta = Join-Path $PSScriptRoot 'respaldos-locales'
    New-Item -ItemType Directory -Path $carpeta -Force | Out-Null
    $respaldo = Join-Path $carpeta ('antes-008-' + [guid]::NewGuid().ToString() + '.dump')
    & $pgDump @conexion -Fc -f $respaldo
    if ($LASTEXITCODE -ne 0) { throw 'Falló el respaldo; no se aplicó la migración.' }
    Write-Host 'Respaldo local creado (carpeta excluida de Git).'
    & $psql @conexion -X -v ON_ERROR_STOP=1 -f (Join-Path $raiz 'database\008_seguridad_bitacora.sql')
    if ($LASTEXITCODE -ne 0) { throw 'No se completó 008; la transacción se revierte. Conserva el mensaje de error.' }
    Write-Host 'Migración 008 aplicada. Ejecuta node pruebas-seguridad/pruebas-sprint6.mjs para verificar.' -ForegroundColor Green
} finally {
    [Environment]::SetEnvironmentVariable('PGPASSWORD', $pgAnterior, 'Process')
    if ($puntero -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero) }
    if ($null -ne $claveSegura) { $claveSegura.Dispose() }
    Pop-Location
}
