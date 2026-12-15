$ErrorActionPreference='Stop'
$project=(Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$state=Join-Path $project 'tmp/phase2-2-processes.json'
if(Test-Path -LiteralPath $state){
    foreach($record in (Get-Content -Raw -LiteralPath $state | ConvertFrom-Json)){
        $proc=Get-Process -Id $record.pid -ErrorAction SilentlyContinue
        if($proc -and $proc.StartTime.ToUniversalTime().Ticks.ToString() -eq $record.started){
            # Stop the API's dedicated ProcessPool worker too.
            taskkill.exe /PID $proc.Id /T /F
        }
    }
}

