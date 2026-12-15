param([switch]$Boundary)
$ErrorActionPreference = 'Stop'
$taskGeoDir = Join-Path $PSScriptRoot 'geo-source/policy'
$taskRegions = @(
 @('LT-03',114.305,30.615), @('LS-03',114.423,30.609), @('LS-04',114.397,30.643),
 @('LS-05',114.133,30.626), @('LS-06',114.476,30.497), @('LS-07',114.320,30.354),
 @('LS-08',114.373,30.877), @('LS-09',114.421,30.651), @('LT-02',114.347,30.551), @('LS-02',114.385,30.509)
)
if ($Boundary) {
 $taskBoundaryBoxes = @(
  @('LT-01',114.23,30.55,114.315,30.61), @('LT-02',114.315,30.515,114.445,30.615),
  @('LT-03',114.285,30.595,114.335,30.65), @('LT-03-north',114.285,30.63,114.335,30.66), @('LS-01',114.18,30.48,114.405,30.685),
  @('LS-02',114.32,30.45,114.445,30.615), @('LS-03',114.397,30.59,114.45,30.64),
  @('LS-04',114.345,30.60,114.43,30.665), @('LS-05',114.045,30.58,114.23,30.70),
  @('LS-06',114.405,30.44,114.555,30.535), @('LS-07',114.27,30.33,114.37,30.41),
  @('LS-08',114.345,30.855,114.405,30.905), @('LS-09',114.40,30.635,114.445,30.67)
 )
 foreach ($taskArea in $taskBoundaryBoxes) {
  $taskCode=$taskArea[0]; $taskIndex=0
  for ($taskX=$taskArea[1]; $taskX -lt $taskArea[3]-.001; $taskX+=.06) {
   for ($taskY=$taskArea[2]; $taskY -lt $taskArea[4]-.001; $taskY+=.05) {
    $taskIndex++; $taskFile=Join-Path $taskGeoDir "$taskCode-boundary-$taskIndex.osm"
    if (Test-Path -LiteralPath $taskFile) { Write-Output "Cached $taskCode-$taskIndex"; continue }
    $taskBox='{0},{1},{2},{3}' -f $taskX,$taskY,[Math]::Min($taskX+.06,$taskArea[3]),[Math]::Min($taskY+.05,$taskArea[4])
    try { Invoke-WebRequest -Uri "https://api.openstreetmap.org/api/0.6/map?bbox=$taskBox" -OutFile $taskFile -TimeoutSec 60; Write-Output "Saved $taskCode-$taskIndex" }
    catch {
     Write-Output "Splitting $taskCode-$taskIndex $($_.Exception.Message)"
     $taskRight=[Math]::Min($taskX+.06,$taskArea[3]);$taskTop=[Math]::Min($taskY+.05,$taskArea[4])
     $taskMidX=($taskX+$taskRight)/2;$taskMidY=($taskY+$taskTop)/2;$taskPart=0
     foreach($taskSplit in @(@($taskX,$taskY,$taskMidX,$taskMidY),@($taskMidX,$taskY,$taskRight,$taskMidY),@($taskX,$taskMidY,$taskMidX,$taskTop),@($taskMidX,$taskMidY,$taskRight,$taskTop))){
      $taskPart++;$taskPartFile=Join-Path $taskGeoDir "$taskCode-boundary-$taskIndex-part-$taskPart.osm"
      if(Test-Path -LiteralPath $taskPartFile){continue}
      $taskPartBox=$taskSplit -join ','
      Invoke-WebRequest -Uri "https://api.openstreetmap.org/api/0.6/map?bbox=$taskPartBox" -OutFile $taskPartFile -TimeoutSec 60
      Write-Output "Saved $taskCode-$taskIndex-part-$taskPart"
     }
    }
   }
  }
 }
 exit
}
foreach ($taskRegion in $taskRegions) {
 $taskCode = $taskRegion[0]; $taskX = $taskRegion[1]; $taskY = $taskRegion[2]
 $taskFile = Join-Path $taskGeoDir "$taskCode.osm"
 if (Test-Path -LiteralPath $taskFile) { Write-Output "Cached $taskCode"; continue }
 $taskBox = '{0},{1},{2},{3}' -f ($taskX-.014),($taskY-.012),($taskX+.014),($taskY+.012)
 Invoke-WebRequest -Uri "https://api.openstreetmap.org/api/0.6/map?bbox=$taskBox" -OutFile $taskFile -TimeoutSec 60
 Write-Output "Saved $taskCode"
}
