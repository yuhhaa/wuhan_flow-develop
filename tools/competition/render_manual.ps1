$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot)
$inputDoc=Join-Path $root 'docs/product-manual/WUHAN FLOW 使用说明与核心算法.docx'
$qa=Join-Path $root 'docs/algorithm-correction/evidence/manual-final'
[void][IO.Directory]::CreateDirectory($qa)
$pdf=Join-Path $qa 'manual.pdf'
$app=$null
$doc=$null
try {
    $app=New-Object -ComObject Word.Application
    $app.Visible=$false
    $app.DisplayAlerts=0
    $doc=$app.Documents.Open($inputDoc,$false,$true,$false)
    $doc.Repaginate()
    $doc.ExportAsFixedFormat($pdf,17,$false)
    [pscustomobject]@{engine='Microsoft Word';version=$app.Version;pages=$doc.ComputeStatistics(2);inputSha256=(Get-FileHash -LiteralPath $inputDoc).Hash} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $qa 'render.json') -Encoding utf8
} finally {
    if($doc){$doc.Close(0);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($doc)}
    if($app){$app.Quit(0);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)}
}
& pdftoppm -r 105 -png $pdf (Join-Path $qa 'page')
exit $LASTEXITCODE
