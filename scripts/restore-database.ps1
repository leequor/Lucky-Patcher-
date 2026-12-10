
param(
    [Parameter(Mandatory = $true)]
    [string]$BackupDirectory
)

$ErrorActionPreference = "Stop"

# Lucky-Patcher database restore
# Requires PostgreSQL client tools (psql).
# Set DATABASE_URL to a separate test database before running.

if (-not $env:DATABASE_URL) {
    throw "DATABASE_URL is not set. Set it to the intended restore target."
}

if (-not (Test-Path $BackupDirectory -PathType Container)) {
    throw "Backup directory does not exist."
}

$SchemaFile = Join-Path $BackupDirectory "schema.sql"
$DataFile = Join-Path $BackupDirectory "data.sql"

if (-not (Test-Path $SchemaFile) -or
    -not (Test-Path $DataFile)) {
    throw "Backup files not found. Expected schema.sql and data.sql."
}

if ((Get-Item $SchemaFile).Length -eq 0 -or
    (Get-Item $DataFile).Length -eq 0) {
    throw "One or more backup files are empty."
}

if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    throw "psql was not found. Install PostgreSQL client tools and add them to PATH."
}

Write-Warning "RESTORE WILL MODIFY THE TARGET DATABASE."
Write-Warning "Use only a separate test database, not the shared project database."

$Confirmation = Read-Host "Type RESTORE to continue"

if ($Confirmation -cne "RESTORE") {
    throw "Restore cancelled."
}

$PreviousPgDatabase = $env:PGDATABASE

try {
    $env:PGDATABASE = $env:DATABASE_URL

    Write-Host "Restoring schema..."
    psql -v ON_ERROR_STOP=1 -f $SchemaFile

    if ($LASTEXITCODE -ne 0) {
        throw "Schema restore failed."
    }

    Write-Host "Restoring data..."
    psql -v ON_ERROR_STOP=1 -f $DataFile

    if ($LASTEXITCODE -ne 0) {
        throw "Data restore failed."
    }

    Write-Host "Restore completed."
}
finally {
    $env:PGDATABASE = $PreviousPgDatabase
}
