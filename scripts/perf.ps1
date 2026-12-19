# PowerShell 7. Use a new synthetic library for every run. No polling or
# writing into temp directories belonging to other NSH test processes.
param(
    [ValidateSet('mixed','long','visual')][string] $Dataset = 'mixed',
    [switch] $Visual,
    [switch] $Windows,
    [ValidateRange(1,3600)][int] $TimeoutSeconds = 600
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local.ps1"
if ($Visual) { $Dataset = 'visual' }
if ($Windows -and $Dataset -eq 'visual') { throw 'Use -Windows only for mixed or long.' }
$scenario = if ($Dataset -eq 'visual') { 'Visual' } elseif ($Windows) { 'Windows' } else { 'Walk' }
$run = '.tools/bench-' + [guid]::NewGuid().ToString('N').Substring(0,12)
$dir = Join-Path $PWD $run
$source = 'apps/desktop'
$ext = 'ext/feedlearn-native'
$null = New-Item -ItemType Directory -Path "$dir/$ext","$dir/data","$dir/shots","$dir/bench"
Write-Host "BENCH $scenario/$Dataset $run"
$data = "$dir/data/feedlearn.db"
cargo run --quiet --locked --release -p feedlearn-core --example seed_benchmark -- $data $Dataset *> "$dir/seed.log"
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $data)) {
    Get-Content "$dir/seed.log" -Tail 6
    throw "Seed failed: $run/seed.log"
}

# Stage the unmodified UI, reader and native extension at the same depth as
# apps/desktop. Only the test entry point supplies an isolated database path.
Copy-Item "$source/nsh.json","$source/nsh.lock","$source/App.tsx","$source/Art.tsx","$source/tsconfig.json" $dir
Copy-Item "$source/$ext/Cargo.toml","$source/$ext/Cargo.lock","$source/$ext/src" "$dir/$ext" -Recurse
if (Test-Path "$source/.nsh/rust/Cargo.lock") {
    $null = New-Item -ItemType Directory -Path "$dir/.nsh/rust"
    Copy-Item "$source/.nsh/rust/Cargo.lock" "$dir/.nsh/rust/"
}
Copy-Item "$source/reader.ts" "$dir/implementation.ts"
Copy-Item "$PSScriptRoot/bench/$scenario.test.tsx" "$dir/bench/"
if ($scenario -eq 'Walk') { Copy-Item "$PSScriptRoot/bench/Walk.tsx" "$dir/bench/" }
$location = ConvertTo-Json -InputObject "$dir/data" -Compress
"export const shots = '$run/shots/';" | Set-Content "$dir/fixture.ts" -Encoding utf8
@"
import { createReader as create } from './implementation';
export type { Mode } from './implementation';
export const createReader = () => create($location);
"@ | Set-Content "$dir/reader.ts" -Encoding utf8

$stdout = "$dir/out.log"
$stderr = "$dir/err.log"
$arguments = @('test',"$run/bench/$scenario.test.tsx")
if ($scenario -ne 'Walk') { $arguments += @('--target','windows','--release','-v') }
# Keep build products outside the per-run directory and share the desktop cache.
$previous = $env:CARGO_TARGET_DIR
$env:CARGO_TARGET_DIR = Join-Path $PWD "$source/target"
$worker = 'nsh-app-feedlearn-native-test'
$old = @(Get-Process -Name $worker -ErrorAction SilentlyContinue | ForEach-Object Id)
try {
    $proc = Start-Process -FilePath (Get-Command nsh).Source -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
} finally {
    $env:CARGO_TARGET_DIR = $previous
}
$watch = [Diagnostics.Stopwatch]::StartNew()
$memory = @{}
try {
    while (!$proc.WaitForExit(80)) {
        if ($watch.Elapsed.TotalSeconds -gt $TimeoutSeconds) {
            throw "Timed out after $TimeoutSeconds s. See $run"
        }
        if ($scenario -eq 'Walk') {
            $hosts = @(Get-Process -Name $worker -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $old })
            if ($hosts.Count -ne 1) { continue }
            $record = Select-String -LiteralPath $stdout,$stderr -Pattern 'WALK .*"count":"?(\d+|search)' | Select-Object -Last 1
            if ($record) {
                $key = $record.Matches[0].Groups[1].Value
                if (!$memory.ContainsKey($key)) {
                    $memory[$key] = [math]::Round($hosts[0].WorkingSet64 / 1MB,2)
                }
            }
        }
    }
} finally {
    if (!$proc.HasExited) { $proc.Kill($true) }
}
$log = @(Get-Content -LiteralPath $stdout,$stderr -Encoding utf8)
$marker = @{Walk='walk 6000';Visual='visual 8';Windows='windows 500'}[$scenario]
if ($proc.ExitCode -ne 0 -or !($log -match '1 test: 1 passed, 0 failed') -or
    !($log -match "BENCH_OK $marker") -or ($log -match 'VISUAL skip|"step":"skip"')) {
    $log | Select-Object -Last 10
    throw "Incomplete $scenario run (exit $($proc.ExitCode)). See $run"
}
if ($scenario -eq 'Visual') {
    $shots = @(Get-ChildItem "$dir/shots/*.png" | Where-Object Length -gt 0)
    if ($shots.Count -ne 8) { throw "Expected 8 screenshots, found $($shots.Count)" }
} elseif ($scenario -eq 'Walk') {
    $rows = @(foreach ($line in $log) {
        if ($line -match 'WALK (\{.*\})') {
            $row = $Matches[1] | ConvertFrom-Json
            $row | Add-Member -NotePropertyName hostWorkingSetMiB -NotePropertyValue $memory[[string]$row.count]
            $row
        }
    })
    $expected = ((0..12 | ForEach-Object { $_ * 500 }) -join ',') + ',search'
    if (($rows | ForEach-Object { $_.count }) -join ',' -ne $expected) {
        throw "Missing benchmark checkpoints. See $run"
    }
    $rows | ConvertTo-Json | Set-Content "$dir/metrics.json" -Encoding utf8
    Write-Host ('Reader start {0:N2} ms, first/last 500 avg {1:N3}/{2:N3} ms, search {3:N2} ms, RSS samples {4}/14' -f $rows[0].startupMs,$rows[1].avgMs,$rows[-2].avgMs,$rows[-1].searchMs,$memory.Count)
}
Write-Host "PASS $marker $run"
exit 0
