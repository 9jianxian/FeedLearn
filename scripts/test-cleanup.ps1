#requires -Version 7.0
# Standalone smoke test of cleanup.ps1 in a throwaway workspace.
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$sandbox = Join-Path $repo ".tools/cleanup-test-$([guid]::NewGuid().ToString('N'))"
$cleanup = Join-Path $sandbox 'scripts/cleanup.ps1'
function Add-Sample([string]$Path,[string]$Value='sample') {
    $file = Join-Path $sandbox $Path
    $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $file)
    Set-Content -LiteralPath $file -Value $Value -NoNewline
    return $file
}
function Assert-File([string]$Path,[bool]$Expected) {
    if ([IO.File]::Exists($Path) -ne $Expected) { throw "Expected exists=$Expected for $Path" }
}
$null = New-Item -ItemType Directory -Path "$sandbox/scripts"
Copy-Item "$PSScriptRoot/cleanup.ps1","$PSScriptRoot/artifacts.ps1" "$sandbox/scripts"
$null = Add-Sample Cargo.toml 'members = ["crates/feedlearn-core"]'
$null = Add-Sample apps/desktop/nsh.json '{"id":"io.github.9jianxian.feedlearn"}'
. $cleanup status
foreach ($row in @(@(19GB,'normal'),@(20GB,'expired'),@(40GB,'deep'),@(60GB,'pressure'))) {
    if ((Get-StorageLevel $row[0]) -ne $row[1]) { throw "Wrong level for $($row[0])" }
}
$external = Add-Sample 'source/keep.log'
$fixture = @{}
$logs = @{}
$reports = @{}
foreach ($n in 1..6) {
    $bench = if ($n -eq 1) { '.tools/bench-{0:x12}' -f $n } else { '.tools/runs/bench-{0:x12}' -f $n }
    $fixture[$n] = Add-Sample "$bench/data/feedlearn.db"
    if ($n -eq 2) { $protectedWal = Add-Sample "$bench/data/feedlearn.db-wal" }
    if ($n -eq 3) { $staleWal = Add-Sample "$bench/data/feedlearn.db-wal" }
    $reports[$n] = Add-Sample "$bench/shots/test.png"
    $verify = ".tools/verify/20260101-000000-00$n"
    $logs[$n] = Add-Sample "$verify/rust.log"
    foreach ($run in $bench,$verify) {
        $group = if ($run -eq $bench) { 'Walk-mixed' } else { 'verify-core' }
        Complete-ArtifactRun "$sandbox/$run" $group
        [IO.File]::SetLastWriteTimeUtc("$sandbox/$run/$artifactMarker",[datetime]::UtcNow.AddDays($n-10))
    }
}
$null = New-Item -ItemType Junction -Path "$sandbox/.tools/bench-000000000001/link" -Target "$sandbox/source"
$private = Add-Sample '.tools/bench-000000000001/data/private.db'
$modified = Add-Sample '.tools/runs/bench-000000000002/data/feedlearn.db' 'edited'
$unmarked = Add-Sample '.tools/bench-000000000000/data/feedlearn.db'
$failed = Add-Sample '.tools/verify/20250101-000000-000/rust.log'
$smoke = '.tools/smoke-' + ('a' * 32)
$exe = Add-Sample "$smoke/FeedLearn-1.0.0-windows/FeedLearn/FeedLearn.exe"
$local = Add-Sample "$smoke/FeedLearn-1.0.0-windows/FeedLearn/FeedLearn-test.local"
$dx = Add-Sample "$smoke/FeedLearn-1.0.0-windows/FeedLearn/dxcompiler.dll"
Complete-ArtifactRun "$sandbox/$smoke" smoke
$profiles = @{}
$portable = @{}
foreach ($n in 1..4) {
    $run = New-TestRunDirectory smoke
    $folder = [IO.Path]::GetRelativePath($sandbox,$run.FullName)
    $portable[$n] = Add-Sample "$folder/FeedLearn-1.0.0-windows/before-migrated/feedlearn.db"
    $profiles[$n] = Add-Sample "$folder/FeedLearn-1.0.0-windows/用户选择/library/feedlearn.db"
    $wal = Add-Sample "$folder/FeedLearn-1.0.0-windows/用户选择/library/feedlearn.db-wal"
    Complete-ArtifactRun $run.FullName smoke
    [IO.File]::SetLastWriteTimeUtc("$($run.FullName)/$artifactMarker",[datetime]::UtcNow.AddDays($n-10))
    if ($n -eq 1) { Set-Content -LiteralPath $wal -Value 'changed' }
}
[IO.File]::SetLastWriteTimeUtc("$sandbox/$smoke/$artifactMarker",[datetime]::UtcNow.AddDays(-20))
if ((Get-RunFileKind smoke 'FeedLearn-1.0.0-rc.1-windows-compact/FeedLearn.exe') -ne 'copy') {throw 'RC smoke copy not recognized'}
if (Get-RunFileKind smoke 'FeedLearn-1.0.0-rc.bad-windows/FeedLearn.exe') {throw 'Malformed release should be ignored'}
foreach ($v in '1.0.0','1.0.1','1.0.2','1.0.3','1.0.10') {
    $pair = foreach ($suffix in 'windows','windows-compact') {
        $file = Add-Sample "release/FeedLearn-$v-$suffix.zip" "$v-$suffix"
        (Get-FileHash -LiteralPath $file).Hash
    }
    Save-VerifiedPackages $v $pair
}
$changed = Add-Sample 'release/FeedLearn-1.0.0-windows-compact.zip' 'edited'
$old = "$sandbox/release/FeedLearn-1.0.1-windows.zip"
$cache = '.tools/cache/debug'
$null = Add-Sample '.tools/cache/CACHEDIR.TAG' 'Signature: 8a477f597d28d172789f06886806bc55'
$lock = Add-Sample "$cache/.cargo-lock"
$inc = Add-Sample "$cache/incremental/lib-0123456789a/s-123/query-cache.bin"
$fresh = Add-Sample "$cache/incremental/lib-0123456789b/s-123/dep-graph.bin"
$secret = Add-Sample "$cache/incremental/lib-0123456789c/s-123/secret.local"
$db = Add-Sample "$cache/build/lib/0000000000000001/out/notes.sqlite"
$units = @{}
foreach ($n in 1..3) {
    $dir = "$cache/build/lib/000000000000000$n"
    $stamp = Add-Sample "$dir/fingerprint/invoked.timestamp"
    $units[$n] = Add-Sample "$dir/out/lib.rlib"
    [IO.Directory]::SetLastWriteTimeUtc("$sandbox/$dir",[datetime]::UtcNow.AddDays($n-15))
    foreach ($path in $stamp,$units[$n]) {
        [IO.File]::SetLastWriteTimeUtc($path,[datetime]::UtcNow.AddDays($n-15))
    }
}
[IO.File]::SetLastWriteTimeUtc($inc,[datetime]::UtcNow.AddDays(-8))
& $cleanup status
& "$PSHOME/pwsh.exe" -NoProfile -File $cleanup full -WhatIf *> $null
if ($LASTEXITCODE) {throw 'Dry run failed'}
foreach ($file in $exe,$logs[1],$fixture[1],$old,$fresh,$inc) { Assert-File $file $true }
& $cleanup quick -ReportsOnly
Assert-File $logs[1] $false
foreach ($file in $logs[2],$exe,$fixture[1],$reports[1],$failed) { Assert-File $file $true }
& $cleanup quick
foreach ($file in $exe,$dx,$staleWal,$portable[2],$profiles[2],$logs[1],$fixture[1],$fixture[3],$reports[1]) { Assert-File $file $false }
foreach ($file in $old,$protectedWal,$portable[1],$portable[3],$profiles[1],$profiles[3],$profiles[4],$modified,$reports[2],$fixture[4],$logs[2]) { Assert-File $file $true }
$busy = [IO.File]::Open("$sandbox/release/FeedLearn-1.0.1-windows-compact.zip",'Open','Read','None')
try { & $cleanup auto; Assert-File $old $true } finally { $busy.Dispose() }
& $cleanup auto
Assert-File $old $false
Assert-File $inc $true
# Isolate the process check to this fixture only.
& {
    function Get-Process { }
    $busy = [IO.File]::Open($lock,'Open','Read','None')
    try { & $cleanup deep; Assert-File $inc $true } finally { $busy.Dispose() }
    & $cleanup deep
    Assert-File $inc $false
    Assert-File $units[2] $false
    Assert-File $units[3] $true
    Assert-File $fresh $true
    $duplicates = @{}
    $android = '.tools/cache/aarch64-linux-android'
    $null = Add-Sample "$android/CACHEDIR.TAG" 'Signature: 8a477f597d28d172789f06886806bc55'
    $null = Add-Sample "$android/runner/.cargo-lock"
    $androidUnits = @{}
    $debugKey = Add-Sample '.tools/android/.android/debug.keystore' 'fixture only'
    $apk = Add-Sample 'release/android/FeedLearn.apk' 'fixture only'
    foreach ($n in 1..3) {
        $unit = "$cache/build/nsh-app-feedlearn-native-test/000000000000000$n"
        $null = Add-Sample "$unit/fingerprint/invoked.timestamp"
        $duplicates[$n] = Add-Sample "$unit/out/runner.exe"
        [IO.Directory]::SetLastWriteTimeUtc("$sandbox/$unit",[datetime]::UtcNow.AddMinutes($n-10))
        $unit = "$android/runner/build/nsh-app-feedlearn-native-android/000000000000000$n"
        $null = Add-Sample "$unit/fingerprint/invoked.timestamp"
        $androidUnits[$n] = Add-Sample "$unit/out/libnsh.so"
        [IO.Directory]::SetLastWriteTimeUtc("$sandbox/$unit",[datetime]::UtcNow.AddMinutes($n-10))
    }
    # Simulate a full workspace without creating a 60 GiB fixture.
    $pressure = Join-Path $sandbox 'scripts/pressure.ps1'
    (Get-Content -Raw -LiteralPath $cleanup).Replace('$before = Measure-WorkspaceBytes $artifactRoot','$before = 60GB') |
        Set-Content -LiteralPath $pressure
    & $pressure auto -KeepWarm
    Assert-File $androidUnits[1] $true
    Assert-File $duplicates[1] $true
    & $pressure auto
    Assert-File $androidUnits[1] $false
    Assert-File $androidUnits[2] $true
    Assert-File $androidUnits[3] $true
    Assert-File $duplicates[1] $false
    Assert-File $duplicates[2] $true
    & $cleanup trim
    Assert-File $duplicates[2] $false
    Assert-File $duplicates[3] $true
    Assert-File $units[3] $true
    & $cleanup full
    Assert-File $debugKey $true
    Assert-File $apk $true
    Assert-File $fresh $false
    Assert-File $units[3] $false
}
foreach ($file in $private,$external,$unmarked,$failed,$modified,$local,$changed,$secret,$db,$units[1],
    "$sandbox/release/FeedLearn-1.0.0-windows.zip","$sandbox/release/FeedLearn-1.0.10-windows.zip") {
    Assert-File $file $true
}
if ($artifactRoot -ne $sandbox -or !(Test-ArtifactPath "$sandbox/scripts") -or
    (Split-Path -Parent $sandbox) -ne (Join-Path $repo '.tools') -or
    (Split-Path -Leaf $sandbox) -notmatch '^cleanup-test-[0-9a-f]{32}$') { throw 'Unsafe test directory' }
[IO.Directory]::Delete("$sandbox/.tools/bench-000000000001/link")
foreach ($file in Get-ArtifactFiles $sandbox) {
    if (!(Test-ArtifactPath $file.FullName)) { throw 'Unsafe fixture path' }
    [IO.File]::Delete($file.FullName)
}
foreach ($dir in Get-ChildItem -LiteralPath $sandbox -Directory -Force -Recurse | Sort-Object { $_.FullName.Length } -Descending) {
    if (!(Test-ArtifactPath $dir.FullName)) { throw 'Unsafe fixture directory' }
    [IO.Directory]::Delete($dir.FullName)
}
[IO.Directory]::Delete($sandbox)
Write-Host 'PASS cleanup retention, budgets, cache locks, receipts, dry run, links and protected files'
