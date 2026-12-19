param(
  [ValidateSet('mixed','long','visual')]
  [string] $Dataset = 'mixed',
  [switch] $Visual,
  [int] $TimeoutSeconds = 300
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local.ps1"
$repo = (Get-Location).Path
$work = Join-Path $repo '.tools/bench'
$data = Join-Path $work "data-$Dataset/feedlearn.db"
New-Item -ItemType Directory -Force -Path $work | Out-Null
if (!(Test-Path -LiteralPath $data)) {
    cargo run --release -p feedlearn-core --example seed_benchmark -- $data $Dataset
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
if ($Visual) {
    $test = 'apps/desktop/bench/Visual.test.tsx'
    $filter = 'visual'
    New-Item -ItemType Directory -Force -Path (Join-Path $work 'shots') | Out-Null
} else {
    $test = 'apps/desktop/bench/Performance.test.tsx'
    $filter = 'preloaded'
}
$stdout = Join-Path $work 'perf-run.out.log'
$stderr = Join-Path $work 'perf-run.err.log'
Remove-Item -LiteralPath $stdout,$stderr -ErrorAction SilentlyContinue
$before = @(Get-ChildItem -LiteralPath $env:TEMP -Directory -Filter 'nsh-test-*' -ErrorAction SilentlyContinue | ForEach-Object Name)
$nsh = (Get-Command nsh).Source
$process = Start-Process -FilePath $nsh -ArgumentList @(
    'test',$test,'--target','windows','--release','-v','--filter',$filter
) -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru -NoNewWindow
$seeded = $false
$watch = [Diagnostics.Stopwatch]::StartNew()
try {
    while (!$process.HasExited -and $watch.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
        $fresh = @(Get-ChildItem -LiteralPath $env:TEMP -Directory -Filter 'nsh-test-*' -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -notin $before -and !(Test-Path -LiteralPath (Join-Path $_.FullName 'feedlearn.db')) })
        if ($fresh.Count -gt 0) {
            Copy-Item -LiteralPath $data -Destination (Join-Path $fresh[0].FullName 'feedlearn.db')
            $seeded = $true
        }
        Start-Sleep -Milliseconds 30
    }
    if (!$process.HasExited) {
        $process.Kill()
        throw "Performance scenario timed out after $TimeoutSeconds seconds"
    }
} finally {
    if (!$process.HasExited) { $process.Kill() }
}
Select-String -Path $stdout,$stderr -Pattern 'PERF|VISUAL|✓ Apps|✗|passed|failed|error js|the app threw' |
    ForEach-Object { $_.Line }
Write-Host "dataset=$Dataset seeded=$seeded exit=$($process.ExitCode)"
exit $process.ExitCode
