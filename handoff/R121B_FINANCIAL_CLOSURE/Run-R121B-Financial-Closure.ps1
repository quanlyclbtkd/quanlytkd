param(
  [string]$SourceRoot = "",
  [string]$ProjectId = "demo-a9r18-r121"
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Fail([string]$Message,[int]$Code=2){
  Write-Host "R12.1-B FINANCIAL CLOSURE: BLOCKED - $Message" -ForegroundColor Red
  exit $Code
}

if($ProjectId -ne 'demo-a9r18-r121'){
  Fail "ProjectId must be demo-a9r18-r121"
}

if([string]::IsNullOrWhiteSpace($SourceRoot)){
  $SourceRoot=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
}else{
  $SourceRoot=(Resolve-Path $SourceRoot).Path
}

if($SourceRoot -match 'quanly-tst'){
  Fail 'Production project/source token detected in SourceRoot'
}

$PkgRoot=(Resolve-Path (Join-Path $SourceRoot '..')).Path
$Evidence=Join-Path $SourceRoot 'evidence\R121B'
New-Item -ItemType Directory -Force -Path $Evidence | Out-Null
$Raw=Join-Path $Evidence 'raw'
New-Item -ItemType Directory -Force -Path $Raw | Out-Null
$RunLog=Join-Path $Raw 'windows-runner.log'
$TranscriptActive=$false

function Stop-RunTranscript {
  if($script:TranscriptActive){
    Stop-Transcript -ErrorAction SilentlyContinue | Out-Null
    $script:TranscriptActive=$false
  }
}

Start-Transcript -Path $RunLog -Force | Out-Null
$TranscriptActive=$true

try {
  Push-Location $SourceRoot

  $required=@(
    'package.json',
    'package-lock.json',
    'firestore.rules',
    'firebase.r121b.json',
    'tools\r121b-financial\run-r121b.mjs',
    'tools\r121b-financial\fixture.mjs',
    'tools\a9r13\vendor\firebase-10.7.1\firebase-firestore.js'
  )

  foreach($f in $required){
    if(-not(Test-Path -LiteralPath $f)){
      Fail "Missing required file: $f"
    }
  }

  $runtimeExpected=@{
    'app.js'='7f49fe5a24d810cee0b7a93240d780820d1dd134510d498b84dbcb928a3f9057';
    'js\modules\finance.js'='c0c40823cb955d1fc32a815ae339579d14ad55839c9ff63628953414a548037d';
    'js\services\finance.service.js'='2bf8b3d1a81858f5999bc68c2603b202af5d448478f174aa16f13337212cf3e7';
    'js\core\tuitionCommandBoundary.js'='73e039d50bc3541e4be2475653da735731d0cd5bcf402104ce8d2d23690a4bdb';
    'firestore.rules'='8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd'
  }

  foreach($kv in $runtimeExpected.GetEnumerator()){
    $actual=(Get-FileHash -Algorithm SHA256 -LiteralPath $kv.Key).Hash.ToLowerInvariant()
    if($actual -ne $kv.Value){
      Fail "Approved R12.1-B source hash mismatch: $($kv.Key) expected=$($kv.Value) actual=$actual"
    }
  }

  # R121B harness-only repair: pure exam fixtures must omit tuitionAmount instead
  # of writing an explicit undefined value rejected by Firestore.
  $FixtureExpected='551b189918518b8edbc0cf275f1fc0baf3549b3abb816635bd821730f4ac9353'
  $FixtureActual=(Get-FileHash -Algorithm SHA256 -LiteralPath 'tools\r121b-financial\fixture.mjs').Hash.ToLowerInvariant()
  if($FixtureActual -ne $FixtureExpected){
    Fail "R121B fixture hash mismatch. Install fixture-R121B-FIXED-v2.mjs as tools\r121b-financial\fixture.mjs. expected=$FixtureExpected actual=$FixtureActual"
  }

  if(-not(Test-Path -LiteralPath 'node_modules')){
    Fail 'node_modules is missing. Reuse the recovered R12.1-A workspace; do not npm install automatically.'
  }

  $Firebase=Join-Path $SourceRoot 'node_modules\.bin\firebase.cmd'
  if(-not(Test-Path -LiteralPath $Firebase)){
    Fail 'Local firebase-tools executable missing'
  }

  $versions=& node -e "console.log(JSON.stringify({firebase:require('firebase/package.json').version,rules:require('@firebase/rules-unit-testing/package.json').version,tools:require('firebase-tools/package.json').version,playwright:require('playwright/package.json').version}))"
  if($LASTEXITCODE -ne 0){
    Fail 'Cannot read locked dependency versions'
  }

  $v=$versions|ConvertFrom-Json
  if($v.firebase -ne '12.15.0' -or $v.rules -ne '5.0.0' -or $v.tools -ne '15.22.3' -or $v.playwright -ne '1.62.1'){
    Fail "Dependency mismatch: $versions"
  }

  $jar=Join-Path $env:USERPROFILE '.cache\firebase\emulators\cloud-firestore-emulator-v1.21.0.jar'
  if(-not(Test-Path -LiteralPath $jar)){
    Fail "Firestore Emulator JAR missing: $jar"
  }

  # java -version writes normal version text to stderr. Start-Process avoids
  # PowerShell 5.1 wrapping that successful output as NativeCommandError.
  $JavaLog=Join-Path $Raw 'java-version.log'
  if(Test-Path -LiteralPath $JavaLog){Remove-Item -LiteralPath $JavaLog -Force}
  $JavaProc=Start-Process -FilePath 'java.exe' -ArgumentList '-version' -NoNewWindow -Wait -PassThru -RedirectStandardError $JavaLog
  if(Test-Path -LiteralPath $JavaLog){Get-Content -LiteralPath $JavaLog | Out-Host}
  if($JavaProc.ExitCode -ne 0){
    Fail "Java is unavailable (exit=$($JavaProc.ExitCode))"
  }

  & node -e "const fs=require('fs');const p=require('playwright');const x=p.chromium.executablePath();if(!x||!fs.existsSync(x))process.exit(2);console.log(x)" |
    Tee-Object -FilePath (Join-Path $Raw 'chromium-path.log')
  if($LASTEXITCODE -ne 0){
    Fail 'Playwright Chromium is unavailable'
  }

  foreach($port in 8180,9099,4173){
    $listeners=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    if($listeners){
      $rows=@()
      foreach($l in $listeners){
        $p=Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)" -ErrorAction SilentlyContinue
        $rows += [pscustomobject]@{
          Port=$port
          PID=$l.OwningProcess
          CommandLine=$p.CommandLine
          Executable=$p.ExecutablePath
        }
      }
      $rows | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $Raw "occupied-port-$port.json")
      Fail "Port $port is already occupied. No process was killed."
    }
  }

  $env:GCLOUD_PROJECT=$ProjectId
  $env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8180'
  $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
  $env:FIREBASE_PROJECT_ID=$ProjectId
  $env:CI='1'

  $cmd='node tools/r121b-financial/run-r121b.mjs'
  Write-Host "Starting isolated R12.1-B emulators for $ProjectId" -ForegroundColor Cyan

  $savedEap=$ErrorActionPreference
  try {
    $ErrorActionPreference='Continue'
    & $Firebase emulators:exec --only firestore,auth --project $ProjectId --config firebase.r121b.json $cmd
    $Exit=$LASTEXITCODE
  }
  finally {
    $ErrorActionPreference=$savedEap
  }

  $manifest=[ordered]@{
    projectId=$ProjectId
    sourceRoot=$SourceRoot
    finishedAt=(Get-Date).ToUniversalTime().ToString('o')
    runnerExitCode=$Exit
    productionDeployAuthorized=$false
    productionRequestAllowed=$false
    runtimeChanged=$false
    rulesChanged=$true
    rulesPatch='R121B_CLAIM_COMPLETENESS_BUDGET_REBALANCE_v10'
    rulesBaselineSha256='ada574d0bdbd7ed9e7a268506cf8c5b2a01687d70ea07910b157e52b5a502c2e'
    rulesActiveSha256='8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd'
    harnessFixturePatched=$true
    harnessFixtureSha256=$FixtureActual
  }

  $manifest | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 (Join-Path $Evidence 'R121B_WINDOWS_RUN.json')

  # The transcript itself is part of evidence, so release its file handle before
  # Compress-Archive. This fixes the previous windows-runner.log sharing error.
  Stop-RunTranscript

  $zip=Join-Path $PkgRoot 'R121B_WINDOWS_FINANCIAL_EVIDENCE.zip'
  if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip -Force}

  Compress-Archive -Path (Join-Path $Evidence '*') -DestinationPath $zip -CompressionLevel Optimal

  $ZipHash=(Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
  ($ZipHash+'  '+(Split-Path -Leaf $zip)) | Set-Content -Encoding ascii ($zip+'.sha256')

  Write-Host "Evidence: $zip" -ForegroundColor Cyan
  Write-Host "SHA256: $ZipHash" -ForegroundColor Cyan

  if($Exit -eq 0){
    Write-Host 'R12.1-B FINANCIAL CLOSURE: PASS' -ForegroundColor Green
    exit 0
  }
  elseif($Exit -eq 1){
    Write-Host 'R12.1-B FINANCIAL CLOSURE: FAIL' -ForegroundColor Red
    exit 1
  }
  else{
    Write-Host 'R12.1-B FINANCIAL CLOSURE: BLOCKED' -ForegroundColor Yellow
    exit 2
  }
}
finally {
  Pop-Location -ErrorAction SilentlyContinue
  Stop-RunTranscript
}
