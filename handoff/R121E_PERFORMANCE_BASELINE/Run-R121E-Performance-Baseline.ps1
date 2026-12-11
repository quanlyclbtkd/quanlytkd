param(
  [string]$SourceRoot = "",
  [string]$ProjectId = "demo-a9r18-r121e",
  [string]$RecoveredDependencySource = "D:\A9R18_R151_R121_FULL_PARTIAL_BLOCKED_TEST_ONLY\production-source"
)

$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$TranscriptActive=$false
$CreatedNodeModulesJunction=$false

function Stop-RunTranscript {
  if($script:TranscriptActive){ Stop-Transcript -ErrorAction SilentlyContinue | Out-Null; $script:TranscriptActive=$false }
}
function Finish-Blocked([string]$Message,[int]$Code=2){
  Write-Host "R12.1-E PERFORMANCE BASELINE: BLOCKED - $Message" -ForegroundColor Yellow
  exit $Code
}
function Sha([string]$Path){ return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant() }

if($ProjectId -ne 'demo-a9r18-r121e'){ Finish-Blocked 'ProjectId must be demo-a9r18-r121e' }
if([string]::IsNullOrWhiteSpace($SourceRoot)){
  $SourceRoot=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
}else{ $SourceRoot=(Resolve-Path $SourceRoot).Path }
$PkgRoot=(Resolve-Path (Join-Path $SourceRoot '..')).Path
$Evidence=Join-Path $SourceRoot 'evidence\R121E'; New-Item -ItemType Directory -Force -Path $Evidence | Out-Null
$Raw=Join-Path $Evidence 'raw'; New-Item -ItemType Directory -Force -Path $Raw | Out-Null
$RunLog=Join-Path $Raw 'windows-r121e-runner.log'
Start-Transcript -Path $RunLog -Force | Out-Null; $TranscriptActive=$true

try {
  Push-Location $SourceRoot
  if($SourceRoot -match 'quanly-tst'){ Finish-Blocked 'Production token detected in SourceRoot' }

  $required=@(
    'package.json','package-lock.json','firestore.rules','firestore.indexes.json','firebase.r121e.json',
    'tools\r121e\run-r121e.mjs','tools\r121e\fixture.mjs','tools\r121e\browser-performance.mjs',
    'tools\r121e\runtime-server.mjs','tools\r121e\static-footprint.mjs',
    'js\core\exam-export-release.json','public\js\core\exam-export-release.json'
  )
  foreach($f in $required){ if(-not(Test-Path -LiteralPath $f)){ Finish-Blocked "Missing required file: $f" } }

  $expected=@{
    'app.js'='7f49fe5a24d810cee0b7a93240d780820d1dd134510d498b84dbcb928a3f9057';
    'js\main.js'='bc87857ea7a8f19a7b2e189f9313a2ac7052f868a0005c06e26638c91f3286ee';
    'index.html'='d61faaaaea0ccdb7b91ef3dba3c97b5687341bc00aad0c43c865d12c277a6541';
    'firestore.rules'='8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd';
    'js\modules\finance.js'='c0c40823cb955d1fc32a815ae339579d14ad55839c9ff63628953414a548037d';
    'js\services\finance.service.js'='4951d21fe078cdf7409699761bf0d5e04c28345c371e12c5e77b2062e76ebb0d';
    'js\services\examCancellationTransaction.js'='4be36631ed3e091f41b49475e44d7f3b1234c1861b132348b11a7f6841f7109a';
    'js\core\tuitionCommandBoundary.js'='73e039d50bc3541e4be2475653da735731d0cd5bcf402104ce8d2d23690a4bdb';
    'js\core\tuitionDebtCanonical.js'='5c8a783af1348601fbcfeacf3c226a9d0d5ce006a4498c2956ae4089ed3471f8';
    'js\core\exam-export-release.json'='112596979df85e3fa713b1d28a49035e748bd5a58bc29b581a9f31846f279517';
    'public\js\core\exam-export-release.json'='112596979df85e3fa713b1d28a49035e748bd5a58bc29b581a9f31846f279517';
    'package-lock.json'='c1030ff5e36f49acfa7ea0bbe05d7229d71c97129af9158a9e91fa6c8dc1785a'
  }
  foreach($kv in $expected.GetEnumerator()){
    $actual=Sha $kv.Key
    if($actual -ne $kv.Value){ Finish-Blocked "Frozen source hash mismatch: $($kv.Key) expected=$($kv.Value) actual=$actual" }
  }

  $addendum=Join-Path $PkgRoot 'R121CD_CLOSURE_ADDENDUM.json'
  if(-not(Test-Path -LiteralPath $addendum)){ Finish-Blocked 'R121CD_CLOSURE_ADDENDUM.json missing from package root' }
  $a=Get-Content -Raw -LiteralPath $addendum | ConvertFrom-Json
  if($a.R12_1_A -ne 'PASS' -or $a.R12_1_B -ne 'PASS' -or $a.R12_1_C -ne 'PASS' -or $a.R12_1_D -ne 'PASS' -or $a.baselineFrozenForR121E -ne $true -or [int]$a.productionRequestCount -ne 0){
    Finish-Blocked 'R12.1-C/D PASS closure addendum is not valid'
  }

  $acceptedEvidence=Join-Path $PkgRoot '_WINDOWS_ACCEPTANCE_EVIDENCE\R121CD_WINDOWS_CLOSURE_EVIDENCE.zip'
  if(-not(Test-Path -LiteralPath $acceptedEvidence)){ Finish-Blocked 'Accepted R121CD Windows evidence missing' }
  $expectedEvidence='989af32608ff9227a6fc0c2c237ae5b2b29066c1d1868e619ee4c1526c0de530'
  if((Sha $acceptedEvidence) -ne $expectedEvidence){ Finish-Blocked 'Accepted R121CD Windows evidence SHA mismatch' }

  # Reuse the verified recovered dependency tree. Never install or update dependencies here.
  if(-not(Test-Path -LiteralPath 'node_modules')){
    if(-not(Test-Path -LiteralPath (Join-Path $RecoveredDependencySource 'node_modules'))){
      Finish-Blocked "node_modules missing and recovered dependency source not found: $RecoveredDependencySource"
    }
    $oldLock=Join-Path $RecoveredDependencySource 'package-lock.json'
    if(-not(Test-Path -LiteralPath $oldLock) -or (Sha $oldLock) -ne $expected['package-lock.json']){
      Finish-Blocked 'Recovered dependency source lockfile mismatch'
    }
    New-Item -ItemType Junction -Path (Join-Path $SourceRoot 'node_modules') -Target (Join-Path $RecoveredDependencySource 'node_modules') | Out-Null
    $CreatedNodeModulesJunction=$true
    Write-Host "Using verified recovered node_modules via junction: $RecoveredDependencySource" -ForegroundColor Cyan
  }

  $Firebase=Join-Path $SourceRoot 'node_modules\.bin\firebase.cmd'
  if(-not(Test-Path -LiteralPath $Firebase)){ Finish-Blocked 'Local firebase-tools executable missing' }
  $versions=& node -e "console.log(JSON.stringify({firebase:require('firebase/package.json').version,rules:require('@firebase/rules-unit-testing/package.json').version,tools:require('firebase-tools/package.json').version,playwright:require('playwright/package.json').version}))"
  if($LASTEXITCODE -ne 0){ Finish-Blocked 'Cannot read dependency versions' }
  $v=$versions|ConvertFrom-Json
  if($v.firebase -ne '12.15.0' -or $v.rules -ne '5.0.0' -or $v.tools -ne '15.22.3' -or $v.playwright -ne '1.62.1'){ Finish-Blocked "Dependency mismatch: $versions" }

  $jar=Join-Path $env:USERPROFILE '.cache\firebase\emulators\cloud-firestore-emulator-v1.21.0.jar'
  if(-not(Test-Path -LiteralPath $jar)){ Finish-Blocked "Firestore Emulator v1.21.0 JAR missing: $jar" }
  $env:FIRESTORE_EMULATOR_BINARY_PATH=$jar

  $JavaLog=Join-Path $Raw 'java-version.log'
  if(Test-Path $JavaLog){Remove-Item $JavaLog -Force}
  $jp=Start-Process -FilePath 'java.exe' -ArgumentList '-version' -NoNewWindow -Wait -PassThru -RedirectStandardError $JavaLog
  if($jp.ExitCode -ne 0){ Finish-Blocked "Java unavailable exit=$($jp.ExitCode)" }

  & node -e "const fs=require('fs'),p=require('playwright'),x=p.chromium.executablePath();if(!x||!fs.existsSync(x))process.exit(2);console.log(x)" | Tee-Object -FilePath (Join-Path $Raw 'chromium-path.log')
  if($LASTEXITCODE -ne 0){ Finish-Blocked 'Playwright Chromium unavailable' }

  foreach($port in 8180,9099,4173){
    $listeners=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    if($listeners){
      $rows=@();foreach($l in $listeners){$p=Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)" -ErrorAction SilentlyContinue;$rows += [pscustomobject]@{Port=$port;PID=$l.OwningProcess;CommandLine=$p.CommandLine;Executable=$p.ExecutablePath}}
      $rows|ConvertTo-Json -Depth 6|Set-Content -Encoding UTF8 (Join-Path $Raw "occupied-port-$port.json")
      Finish-Blocked "Port $port occupied. No process was killed."
    }
  }

  $env:GCLOUD_PROJECT=$ProjectId
  $env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8180'
  $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
  $env:FIREBASE_PROJECT_ID=$ProjectId
  $env:CI='1'

  $cmd='node tools/r121e/run-r121e.mjs'
  Write-Host "Starting isolated R12.1-E performance baseline for $ProjectId" -ForegroundColor Cyan
  $saved=$ErrorActionPreference
  try{
    $ErrorActionPreference='Continue'
    & $Firebase emulators:exec --only firestore,auth --project $ProjectId --config firebase.r121e.json $cmd
    $Exit=$LASTEXITCODE
  }finally{$ErrorActionPreference=$saved}

  $releasePath=Join-Path $Evidence 'R121E_RELEASE_STATUS.json'
  $release=$null;if(Test-Path $releasePath){$release=Get-Content -Raw -LiteralPath $releasePath|ConvertFrom-Json}
  $e=if($release){$release.R12_1_E}else{'NOT_RUN'}
  $run=[ordered]@{
    projectId=$ProjectId;sourceRoot=$SourceRoot;finishedAt=(Get-Date).ToUniversalTime().ToString('o');
    runnerExitCode=$Exit;R12_1_A='PASS';R12_1_B='PASS';R12_1_C='PASS';R12_1_D='PASS';R12_1_E=$e;
    rulesSha256=(Sha 'firestore.rules');runtimeSha256=(Sha 'app.js');
    measurementScope='LOCAL_EMULATOR_SYNTHETIC';optimizationApplied=$false;
    productionDeployAuthorized=$false;productionHostedWriteAuthorized=$false;
    createdNodeModulesJunction=$CreatedNodeModulesJunction
  }
  $run|ConvertTo-Json -Depth 8|Set-Content -Encoding UTF8 (Join-Path $Evidence 'R121E_WINDOWS_RUN.json')

  Stop-RunTranscript
  $zip=Join-Path $PkgRoot 'R121E_WINDOWS_PERFORMANCE_EVIDENCE.zip'
  if(Test-Path $zip){Remove-Item $zip -Force}
  Compress-Archive -Path (Join-Path $Evidence '*') -DestinationPath $zip -CompressionLevel Optimal
  $zh=Sha $zip
  ($zh+'  '+(Split-Path -Leaf $zip))|Set-Content -Encoding ascii ($zip+'.sha256')
  Write-Host "Evidence: $zip" -ForegroundColor Cyan
  Write-Host "SHA256: $zh" -ForegroundColor Cyan

  if($Exit -eq 0 -and $e -eq 'PASS'){
    Write-Host 'R12.1-E PERFORMANCE BASELINE: PASS' -ForegroundColor Green
    Write-Host 'MEASUREMENT_SCOPE=LOCAL_EMULATOR_SYNTHETIC' -ForegroundColor Green
    Write-Host 'OPTIMIZATION_APPLIED=FALSE' -ForegroundColor Green
    Write-Host 'NEXT_PHASE=R12.1-E REVIEW / OPTIMIZATION DECISION' -ForegroundColor Green
    exit 0
  }
  Write-Host "R12.1-E PERFORMANCE BASELINE: $e" -ForegroundColor Red
  Write-Host 'NEXT_PHASE=HOLD_PERFORMANCE_BASELINE' -ForegroundColor Red
  exit 1
}
finally {
  Pop-Location -ErrorAction SilentlyContinue
  Stop-RunTranscript
  if($CreatedNodeModulesJunction -and (Test-Path -LiteralPath (Join-Path $SourceRoot 'node_modules'))){
    cmd /c rmdir "$(Join-Path $SourceRoot 'node_modules')" | Out-Null
  }
}
