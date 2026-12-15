param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$rows = @(Import-Csv (Join-Path $PSScriptRoot 'changes.csv') | Where-Object { $_.kind -in 'modified','new-code' })
foreach ($row in $rows) {
    $target = (Resolve-Path (Join-Path $root $row.path)).Path
    if (-not $target.StartsWith($root + [IO.Path]::DirectorySeparatorChar) -or
        (Get-FileHash -LiteralPath $target).Hash -ne $row.sha256) { throw "Current file differs: $target" }
    if ($row.kind -eq 'modified') {
        $original = Join-Path $PSScriptRoot $row.backup
        if ((Get-FileHash -LiteralPath $original).Hash -ne $row.before) { throw "Backup differs: $original" }
    } elseif (Test-Path -LiteralPath (Join-Path $PSScriptRoot ('rollback-added/' + $row.path))) { throw "Rollback destination occupied: $target" }
}
if (-not $Apply) { Write-Output "Verified $($rows.Count) files. Use -Apply to restore."; return }
foreach ($row in $rows) {
    $target = Join-Path $root $row.path
    if ($row.kind -eq 'modified') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $row.backup) -Destination $target }
    else {
        $destination = Join-Path $PSScriptRoot ('rollback-added/' + $row.path)
        New-Item -ItemType Directory -Force (Split-Path $destination) | Out-Null
        Move-Item -LiteralPath $target -Destination $destination
    }
}
