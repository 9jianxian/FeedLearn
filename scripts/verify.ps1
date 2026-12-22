#requires -Version 7.0
param(
    [ValidateSet('quick','core','ui','full','release')]
    [string] $Mode = 'quick',
    [string] $Filter,
    [switch] $IsolatedId
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if ($Filter -and $Mode -notin 'core','ui') { throw '-Filter requires core or ui' }
if ($IsolatedId -and $Mode -ne 'release') { throw '-IsolatedId requires release' }
$logs = '.tools/verify/' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
$null = New-Item -ItemType Directory -Path $logs
Write-Host "VERIFY $Mode | $logs"

function Invoke-VerificationStep {
    param([string] $Name, [scriptblock] $Run, [string] $Kind = '')
    $file = "$logs/$Name.log"
    $global:LASTEXITCODE = 0
    try {
        & $Run *> $file
        $code = $LASTEXITCODE
        $info = ''
        if ($code -ne 0) { throw "exit $code" }
        if ($Kind -in 'cargo','nsh') {
            $pattern = if ($Kind -eq 'cargo') { 'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored' }
                       else { '(\d+) tests?: (\d+) passed, 0 failed' }
            $summaries = @(Select-String -LiteralPath $file -Pattern $pattern)
            $passed = 0
            $skipped = 0
            foreach ($item in $summaries) {
                $groups = $item.Matches[0].Groups
                if ($Kind -eq 'cargo') {
                    $passed += [int]$groups[1].Value
                    $skipped += [int]$groups[2].Value
                } else {
                    $passed += [int]$groups[2].Value
                    $skipped += [int]$groups[1].Value - [int]$groups[2].Value
                }
            }
            if ($passed -eq 0) { throw 'zero matching tests or missing result' }
            if ($skipped -or (Select-String -LiteralPath $file -Pattern 'VISUAL skip|"step"\s*:\s*"skip"')) {
                throw "SKIP detected, results incomplete"
            }
            $info = " ($passed tests)"
        } elseif ($Kind -eq 'bench') {
            $summary = Select-String -LiteralPath $file -Pattern '^(BENCH |PASS |Reader start )'
            if (!($summary.Line -match '^PASS ')) { throw 'benchmark did not finish' }
            $info = ' | ' + ($summary.Line -join ' | ')
        }
        Write-Host "PASS $Name$info"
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
    # Only project documentation. User samples may intentionally contain broken links.
    $docs = @(':(top,glob)*.md',':(top,glob)docs/**/*.md',':!FeedLearn.md')
    $changed = @(git -c core.quotePath=false diff HEAD --name-only --diff-filter=ACMR -- $docs)
    if ($LASTEXITCODE) { throw 'Cannot list modified documentation' }
    $changed += @(git -c core.quotePath=false ls-files --others --exclude-standard -- $docs)
    if ($LASTEXITCODE) { throw 'Cannot list new documentation' }
    foreach ($path in $changed) {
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
    foreach ($path in Get-ChildItem scripts -Filter '*.ps1') {
        $errors = $null
        $null = [System.Management.Automation.Language.Parser]::ParseFile($path.FullName,[ref]$null,[ref]$errors)
        if ($errors) { throw "$($path.Name) $($errors[0].Message)" }
    }
}
function Complete-Verification {
    . "$PSScriptRoot/artifacts.ps1"
    Complete-ArtifactRun (Join-Path $PWD $logs) "verify-$Mode"
    if ($Mode -eq 'quick') { & "$PSScriptRoot/cleanup.ps1" quick }
    else { & "$PSScriptRoot/cleanup.ps1" auto }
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
    Invoke-VerificationStep 'types' { & ./scripts/desktop.ps1 check }
    Invoke-VerificationStep 'headless' {
        if ($Filter) { nsh test apps/desktop --filter $Filter }
        else { & ./scripts/desktop.ps1 test }
    } 'nsh'
}
if ($complete) {
    Invoke-VerificationStep 'cleanup' { & ./scripts/test-cleanup.ps1 }
    Invoke-VerificationStep 'windows' { & ./scripts/desktop.ps1 windows } 'nsh'
    Invoke-VerificationStep 'walk' { & ./scripts/perf.ps1 -Dataset mixed } 'bench'
    Invoke-VerificationStep 'visual' { & ./scripts/perf.ps1 -Visual -TimeoutSeconds 1200 } 'bench'
    Invoke-VerificationStep 'preloaded' { & ./scripts/perf.ps1 -Windows } 'bench'
    Invoke-VerificationStep 'update' { & ./scripts/perf.ps1 -Update } 'bench'
}
if ($Mode -eq 'release') {
    Invoke-VerificationStep 'package' { & ./scripts/desktop.ps1 compact }
    Invoke-VerificationStep 'smoke' { & ./scripts/smoke.ps1 -IsolatedId:$IsolatedId }
    Get-Content "$logs/smoke.log" | Select-String '^ZIP ' | ForEach-Object { Write-Host $_.Line }
}
Complete-Verification
Write-Host "PASS $Mode"
exit 0
