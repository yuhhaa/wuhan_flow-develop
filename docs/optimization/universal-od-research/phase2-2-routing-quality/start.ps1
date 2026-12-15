$ErrorActionPreference='Stop'
$project=(Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$site=Join-Path $project 'web'
$state=Join-Path $project 'tmp/phase2-2-processes.json'
$records=@()
foreach ($port in @(5395,5396)) {
    $client=[Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1',$port) } catch [Net.Sockets.SocketException] {}
    $busy=$client.Connected
    $client.Dispose()
    if ($busy) { throw "端口 $port 已占用" }
}
try {
    $backend=Start-Process -FilePath (Get-Command python).Source -ArgumentList '-B','preview.py','--port','5395' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    $records+=@{pid=$backend.Id;started=$backend.StartTime.ToUniversalTime().Ticks.ToString()}
    $frontend=Start-Process -FilePath (Get-Command node).Source -ArgumentList 'node_modules/vite/bin/vite.js','preview','--mode','routing-quality','--config','vite.routing-phase22.config.ts' -WorkingDirectory $site -WindowStyle Hidden -PassThru
    $records+=@{pid=$frontend.Id;started=$frontend.StartTime.ToUniversalTime().Ticks.ToString()}
    $records | ConvertTo-Json | Set-Content -LiteralPath $state
    $ok=$false
    for ($i=0;$i -lt 30;$i++) {
        try {
            $reply=Invoke-RestMethod -Uri 'http://127.0.0.1:5396/phase22/config' -TimeoutSec 2
            if($reply.version -like 'phase2.2-*') {$ok=$true; break}
        } catch {}
        Start-Sleep -Milliseconds 500
    }
    if(!$ok){throw '候选健康检查失败'}
    Write-Output 'http://127.0.0.1:5396/routing'
} catch {
    foreach($record in $records){Stop-Process -Id $record.pid -ErrorAction SilentlyContinue}
    throw
}

