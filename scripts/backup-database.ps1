
$ErrorActionPreference = "Stop"

# Lucky-Patcher database backup
# Run from the repository root:
# powershell -ExecutionPolicy Bypass -File scripts/backup-database.ps1

$BackupRoot = Join-Path $PSScriptRoot "..\backups"
$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupDirectory = Join-Path $BackupRoot $Timestamp

# Verify Supabase CLI is available.
if (-not (Test-Path (Join-Path $PSScriptRoot "..\node_modules\.bin\supabase.cmd"))) {
    Write-Warning "Local Supabase CLI executable was not found. The npx command will attempt to use the project dependency."
}

New-Item -ItemType Directory -Path $BackupDirectory -Force | Out-Null

$SchemaFile = Join-Path $BackupDirectory "schema.sql"
$DataFile = Join-Path $BackupDirectory "data.sql"

Write-Host "Starting database schema backup..."

npx.cmd supabase db dump --linked --file $SchemaFile

if ($LASTEXITCODE -ne 0) {
    throw "Schema backup failed."
}

if (-not (Test-Path $SchemaFile) -or (Get-Item $SchemaFile).Length -eq 0) {
    throw "Schema backup file is missing or empty."
}

Write-Host "Starting database data backup..."

npx.cmd supabase db dump --linked --data-only --use-copy --file $DataFile

if ($LASTEXITCODE -ne 0) {
    throw "Data backup failed."
}

if (-not (Test-Path $DataFile) -or (Get-Item $DataFile).Length -eq 0) {
    throw "Data backup file is missing or empty."
}

Write-Host ""
Write-Host "Backup completed successfully."
Write-Host "Backup directory: $BackupDirectory"
Write-Host "Schema: $SchemaFile"
Write-Host "Data: $DataFile"
