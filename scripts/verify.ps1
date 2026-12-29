#requires -Version 7.0
param(
    [ValidateSet('quick','core','ui','full','release','plan','auto','module','inventory')]
    [string] $Mode = 'quick',
    [string] $Filter,
    [string] $OutputDirectory = "release",
    [switch] $DeferCleanup,
    [switch] $IsolatedId,
    [string[]] $Name,
    [string[]] $Files,
    [switch] $Force,
    [switch] $Stress,
    [switch] $AndroidSmoke,
    [ValidateSet('reader','settings','backup','about','images','storage')][string] $Visual
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if ($Filter -and $Mode -notin 'core','ui') { throw '-Filter requires core or ui' }
if ($IsolatedId -and $Mode -ne 'release') { throw '-IsolatedId requires release' }
if ($AndroidSmoke -and $Mode -notin 'plan','auto') {throw '-AndroidSmoke requires plan or auto'}
if ($Files -and $Mode -ne 'plan') {throw '-Files only simulates changes in plan mode'}
if ($Mode -in 'plan','auto','module','inventory') {
    if ($Mode -eq 'module' -and !$Name) {throw 'module requires -Name'}
    if ($Name -and ($Files -or $Mode -notin 'plan','module')) {throw 'Use -Name with plan or module'}
    & "$PSScriptRoot/validation/run.ps1" -Mode $Mode -Modules $Name -Files $Files -AndroidSmoke:$AndroidSmoke -Force:$Force -Stress:$Stress -Visual $Visual
    return
}
if ($Name -or $Force -or $Stress -or $Visual) {throw 'Use plan, auto or module for incremental options'}
$logs = '.tools/verify/' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
$null = New-Item -ItemType Directory -Path $logs
Write-Host "VERIFY $Mode | $logs"

. "$PSScriptRoot/results.ps1"
function Invoke-VerificationStep {
    param([string] $Name, [scriptblock] $Run, [string] $Kind = '')
    $watch=[Diagnostics.Stopwatch]::StartNew()
    $file = "$logs/$Name.log"
    $global:LASTEXITCODE = 0
    try {
        & $Run *> $file
        $code = $LASTEXITCODE
        $info = ''
        if ($code -ne 0) { throw "exit $code" }
        if ($Kind -in 'cargo','nsh') {
            $cases = @()
            if ($Name -eq 'windows') {
                $cases = @('winflow settings main window restores','winflow settings restores a maximized',
                    'winflow settings close prompt','winflow settings invalid saved close',
                    'winflow reader annotations','winflow reader navigation','winflow reader keyboard',
                    'winflow reader import menu','winflow reader review feedback')
            }
            $passed = Confirm-TestResults $file $Kind $cases
            $info = " ($passed tests)"
        } elseif ($Kind -eq 'bench') {
            $summary = Select-String -LiteralPath $file -Pattern '^(BENCH |PASS |Reader start )'
            if (!($summary.Line -match '^PASS ')) { throw 'benchmark did not finish' }
            $info = ' | ' + ($summary.Line -join ' | ')
        }
        Write-Host "PASS $Name$info | $([Math]::Round($watch.Elapsed.TotalSeconds,2))s"
    } catch {
        Write-Host "FAIL $Name ($($_.Exception.Message)) | $file"
        if (Test-Path $file) {
            $lines = @(Get-Content $file)
            $first = Select-String -LiteralPath $file -Pattern 'error[: \[]|✗|panicked at|Exception:|^FAIL' | Select-Object -First 1
            $from = if ($first) { [Math]::Max(0,$first.LineNumber-2) } else { [Math]::Max(0,$lines.Count-8) }
            $lines | Select-Object -Skip $from -First 10 | ForEach-Object { Write-Host $_.Substring(0,[Math]::Min(260,$_.Length)) }
        }
        exit 1
    }
}

Invoke-VerificationStep 'diff' {
    git diff --check
    if ($LASTEXITCODE -eq 0) { git diff --cached --check }
}
Invoke-VerificationStep 'links' {
    # Check inbound links too when a page moves. Fixtures and embedded notes are data.
    $docs = @(':(top,glob)*.md',':(top,glob)docs/**/*.md',':(top,glob)apps/**/README.md')
    $pages = @(git -c core.quotePath=false ls-files --cached --others --exclude-standard -- $docs)
    if ($LASTEXITCODE) { throw 'Cannot list project documentation' }
    foreach ($path in $pages) {
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { continue }
        $doc = Get-Item -LiteralPath $path
        $body = (Get-Content -LiteralPath $path -Raw) -replace '(?ms)^~~~.*?^~~~|^```.*?^```', ''
        foreach ($link in [regex]::Matches($body, '\]\((?![a-zA-Z][\w+.-]*:|[/\\#])([^\s)#?]+)')) {
            $target = [uri]::UnescapeDataString($link.Groups[1].Value)
            if (!(Test-Path -LiteralPath (Join-Path $doc.DirectoryName $target))) {
                throw "Broken link in $path -> $target"
            }
        }
    }
}
Invoke-VerificationStep 'scripts' {
    foreach ($path in Get-ChildItem scripts -Filter '*.ps1' -File -Recurse | Where-Object FullName -NotMatch '[\\/]target[\\/]') {
        $errors = $null
        $null = [System.Management.Automation.Language.Parser]::ParseFile($path.FullName,[ref]$null,[ref]$errors)
        if ($errors) { throw "$($path.Name) $($errors[0].Message)" }
    }
}
function Complete-Verification {
    . "$PSScriptRoot/artifacts.ps1"
    Complete-ArtifactRun (Join-Path $PWD $logs) "verify-$Mode"
    if ($Mode -notin 'full','release' -or $DeferCleanup) { & "$PSScriptRoot/cleanup.ps1" quick -ReportsOnly }
    else { & "$PSScriptRoot/cleanup.ps1" auto -KeepWarm }
}
if ($Mode -eq 'quick') { Complete-Verification; exit 0 }

. "$PSScriptRoot/local.ps1"
$complete = $Mode -in 'full','release'
if ($complete -or $Mode -eq 'core') {
    Invoke-VerificationStep 'fmt' { cargo fmt --all -- --check }
    Invoke-VerificationStep 'clippy' { cargo clippy --workspace --all-targets --locked -- -D warnings }
    Invoke-VerificationStep 'rust' {
        if ($Filter) { cargo test --locked -p feedlearn-core -- $Filter }
        else { cargo test --workspace --locked }
    } 'cargo'
}
if ($complete -or $Mode -eq 'ui') {
    Invoke-VerificationStep 'bridge-fmt' { cargo fmt --manifest-path apps/desktop/ext/feedlearn-native/Cargo.toml -- --check }
    Invoke-VerificationStep 'bridge-clippy' { cargo clippy --manifest-path apps/desktop/ext/feedlearn-native/Cargo.toml --all-targets --locked -- -D warnings }
    Invoke-VerificationStep 'types' { & ./scripts/desktop.ps1 check }
    Invoke-VerificationStep 'headless' {
        if ($Filter) { nsh test apps/desktop --filter $Filter }
        else { & ./scripts/desktop.ps1 test }
    } 'nsh'
}
if ($complete) {
    $nativeDigest=Get-DesktopNativeDigest "$logs/headless.log"
    if ($nativeDigest) {Write-Host "NATIVE $nativeDigest"}
    Invoke-VerificationStep 'workflow' { & ./scripts/test-workflow.ps1 }
    Invoke-VerificationStep 'cleanup' { & ./scripts/test-cleanup.ps1 }
    Invoke-VerificationStep 'windows' { & ./scripts/desktop.ps1 windows } 'nsh'
    Invoke-VerificationStep 'walk' { & ./scripts/perf.ps1 -Dataset mixed } 'bench'
    Invoke-VerificationStep 'visual' { & ./scripts/perf.ps1 -Visual -TimeoutSeconds 1200 } 'bench'
    Invoke-VerificationStep 'preloaded' { & ./scripts/perf.ps1 -Windows } 'bench'
    Invoke-VerificationStep 'update' { & ./scripts/perf.ps1 -Update } 'bench'
}
if ($Mode -eq 'release') {
    Invoke-VerificationStep 'package' { & ./scripts/desktop.ps1 compact -OutputDirectory $OutputDirectory }
    Invoke-VerificationStep 'smoke' { & ./scripts/smoke.ps1 -IsolatedId:$IsolatedId -OutputDirectory $OutputDirectory }
    Get-Content "$logs/smoke.log" | Select-String '^ZIP ' | ForEach-Object { Write-Host $_.Line }
}
Complete-Verification
Write-Host "PASS $Mode"
exit 0
