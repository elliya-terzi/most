param([switch]$Restart,[switch]$NoBrowser,[ValidateRange(1024,65535)][int]$Port=3001)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$node=(Get-Command node.exe -ErrorAction Stop).Source
if([int](((& $node --version)-replace '^v','')-split '\.')[0] -lt 24){throw 'Node.js 24+ is required.'}
$state=Join-Path $root 'data'
New-Item -ItemType Directory -Path $state -Force | Out-Null
$pidFile=Join-Path $state ("most-"+$Port+".pid")
$entry=Join-Path $root 'server.mjs'
$url="http://127.0.0.1:$Port"
$owned=$null
if(Test-Path -LiteralPath $pidFile){
 $saved=(Get-Content -Raw -LiteralPath $pidFile).Trim()
 if($saved -match '^\d+$'){
  $candidate=Get-CimInstance Win32_Process -Filter "ProcessId=$saved" -ErrorAction SilentlyContinue
  if($candidate -and $candidate.Name -eq 'node.exe' -and $candidate.CommandLine.Contains('"'+$entry+'"')){$owned=$candidate}
 }
}
function Ready {try{$x=Invoke-RestMethod -TimeoutSec 2 -Uri "$url/api/health";return ($x.ok -and $x.app -eq 'most')}catch{return $false}}
if($owned -and !$Restart -and (Ready)){Write-Host "Most is ready: $url";if(!$NoBrowser){Start-Process $url};return}
if($owned -and !$Restart){throw 'The Most worker exists but is not ready. Review data/most.err.log before using -Restart.'}
if($owned -and $Restart){
 Stop-Process -Id $owned.ProcessId
 for($i=0;$i -lt 30 -and (Get-Process -Id $owned.ProcessId -ErrorAction SilentlyContinue);$i++){Start-Sleep -Milliseconds 100}
}
if(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue){throw "Port $Port is used. No other process was stopped. Use -Port 3002."}
$env:MOST_HOST='127.0.0.1'
$env:MOST_PORT=[string]$Port
$worker=Start-Process -FilePath $node -ArgumentList ('"'+$entry+'"') -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $state 'most.out.log') -RedirectStandardError (Join-Path $state 'most.err.log')
Set-Content -LiteralPath $pidFile -Value $worker.Id -Encoding ascii
for($i=0;$i -lt 50;$i++){
 if(Ready){Write-Host "Most is ready: $url";if(!$NoBrowser){Start-Process $url};return}
 if($worker.HasExited){break}
 Start-Sleep -Milliseconds 200
}
throw 'Most did not become ready. Review data/most.err.log.'
