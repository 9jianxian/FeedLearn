#requires -Version 7.0
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('status','quick','deep','trim','full','auto')]
    [string]$Mode = 'status',
    [switch]$KeepWarm,
    [switch]$ReportsOnly
)
$ErrorActionPreference = 'Stop'
if ($ReportsOnly -and $Mode -ne 'quick') {throw '-ReportsOnly requires quick'}
. "$PSScriptRoot/artifacts.ps1"
$toolsDir = Join-Path $artifactRoot '.tools'
$appFile = Join-Path $artifactRoot 'apps/desktop/nsh.json'
if (!(Test-ArtifactPath $appFile) -or (Get-Content -Raw -LiteralPath $appFile | ConvertFrom-Json).id -ne 'io.github.9jianxian.feedlearn' -or
    !(Select-String -LiteralPath (Join-Path $artifactRoot 'Cargo.toml') -SimpleMatch 'crates/feedlearn-core' -Quiet)) {
    throw 'Expected the FeedLearn workspace'
}

# Logical sizes are a budget indicator. Never follow junctions, even for reporting.
function Measure-WorkspaceBytes([IO.DirectoryInfo]$Directory) {
    [long]$total = 0
    try {
        foreach ($item in $Directory.EnumerateFileSystemInfos()) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            if ($item -is [IO.DirectoryInfo]) {
                $bytes = Measure-WorkspaceBytes $item
                $total += $bytes
                if ($Mode -eq 'status' -and $bytes -ge 100MB -and
                    $Directory.FullName -in $artifactRoot,$toolsDir) {
                    $name = [IO.Path]::GetRelativePath($artifactRoot,$item.FullName)
                    Write-Host ('  {0,7:N2} GiB  {1}' -f ($bytes/1GB),$name)
                }
            } else { $total += $item.Length }
        }
    } catch { $script:incomplete = $true }
    return $total
}

function Get-StorageLevel([long]$Bytes) {
    if ($Bytes -ge 60GB) { return 'pressure' }
    if ($Bytes -ge 40GB) { return 'deep' }
    if ($Bytes -ge 20GB) { return 'expired' }
    return 'normal'
}

# Each candidate is discovered within a fixed parent. A receipt can veto removal,
# never introduce extra paths. No recursive deletion, even of empty directories.
function Remove-ArtifactFile([IO.FileInfo]$File) {
    if (!(Test-ArtifactPath $File.FullName)) { throw 'Unsafe artifact path' }
    $size = $File.Length
    if ($PSCmdlet.ShouldProcess($File.FullName,'Remove generated file')) {
        [IO.File]::Delete($File.FullName)
        $script:removed += $size
        $script:count++
    }
}

function Clear-EmptyFolders([IO.DirectoryInfo]$Directory) {
    foreach ($child in $Directory.EnumerateDirectories()) {
        if ($child.Name -in '.git','target' -or $child.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        Clear-EmptyFolders $child
    }
    if (!$Directory.EnumerateFileSystemInfos().GetEnumerator().MoveNext() -and (Test-ArtifactPath $Directory.FullName) -and
        $PSCmdlet.ShouldProcess($Directory.FullName,'Remove empty directory')) {
        [IO.Directory]::Delete($Directory.FullName)
    }
}

function Get-CompletedRuns {
    $verify = Join-Path $toolsDir 'verify'
    $parents = if ($ReportsOnly) { @($verify) } else { @($toolsDir,(Join-Path $toolsDir 'runs'),$verify) }
    foreach ($parent in $parents) {
        if (![IO.Directory]::Exists($parent) -or !(Test-ArtifactPath $parent)) { continue }
        foreach ($dir in ([IO.DirectoryInfo]$parent).EnumerateDirectories()) {
            if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            $pattern = if ($parent -eq $verify -and $dir.Name -match '^\d{8}-\d{6}-\d{3}$') { '^verify-(quick|core|ui|full|release)$' }
                elseif ($parent -ne $verify -and $dir.Name -match '^bench-[0-9a-f]{12}$') { '^((Walk|Visual|Windows|Update)-(mixed|long|visual)|Walk-(50k|100k)|Visual-(reader|settings|backup|about|storage|images))$' }
                elseif ($parent -ne $verify -and $dir.Name -match '^smoke-[0-9a-f]{32}$') { '^smoke$' }
                else { continue }
            $receipt = Join-Path $dir.FullName $artifactMarker
            if (![IO.File]::Exists($receipt) -or !(Test-ArtifactPath $receipt)) { continue }
            try {
                $record = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json -AsHashtable
                if ($record.group -match $pattern -and $record.files -is [Collections.IDictionary]) {
                    [pscustomobject]@{ Dir=$dir; Group=$record.group; Files=$record.files; Date=[IO.File]::GetLastWriteTimeUtc($receipt) }
                }
            } catch { Write-Warning "Unreadable receipt $receipt" }
        }
    }
}

function Test-SavedArtifact([IO.FileInfo]$File,[string]$Hash) {
    if (!$File.Exists -or !(Test-ArtifactPath $File.FullName) -or $File.IsReadOnly) { return $false }
    try {
        $stream = $File.Open('Open','Read','None')
        try { return (Get-FileHash -InputStream $stream).Hash -eq $Hash }
        finally { $stream.Dispose() }
    } catch {
        Write-Warning "Skipping busy file $File"
        return $false
    }
}

function Clear-CompletedRuns {
    $seen = @{}
    foreach ($run in Get-CompletedRuns | Sort-Object Date -Descending) {
        $index = ++$seen[$run.Group]
        if ($run.Group -ne 'smoke' -and $index -le 3) { continue }
        if ($run.Group -like 'verify-*' -and $index -le 5) { continue }
        $base = $run.Dir.FullName
        $files = @(Get-ArtifactFiles $run.Dir)
        $keep = $false
        # Treat each isolated run's synthetic data as a unit, including SQLite sidecars.
        $protect = $run.Group -eq 'smoke' -and $index -le 2
        if (!$protect -and $run.Group -notlike 'verify-*') {
            foreach ($file in $files) {
                $name = [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
                $kind = Get-RunFileKind $run.Group $name
                if (($kind -eq 'fixture' -and
                    (!$run.Files[$name] -or !(Test-SavedArtifact $file $run.Files[$name]))) -or
                    ($name -match '(^|/)feedlearn\.db-' -and !$kind)) {
                    $protect = $true
                    break
                }
            }
        }
        foreach ($file in $files) {
            $name = [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
            if ($name -eq $artifactMarker) { continue }
            $kind = Get-RunFileKind $run.Group $name
            if (!$kind -or !$run.Files[$name]) { continue }
            if ($kind -eq 'fixture' -and $protect) { $keep = $true; continue }
            if ($kind -eq 'report' -and $index -le 5) { $keep = $true; continue }
            if (!(Test-SavedArtifact $file $run.Files[$name])) { $keep = $true; continue }
            Remove-ArtifactFile $file
        }
        if (!$keep) { Remove-ArtifactFile (Join-Path $base $artifactMarker) }
        Clear-EmptyFolders $run.Dir
    }
}

function Clear-VerifiedPackages {
    $receipts = Join-Path $toolsDir 'verified-zips'
    $release = Join-Path $artifactRoot 'release'
    foreach ($dir in $receipts,$release) {
        if (![IO.Directory]::Exists($dir) -or !(Test-ArtifactPath $dir)) { return }
    }
    $valid = 0
    $records = ([IO.DirectoryInfo]$receipts).EnumerateFiles('*.sha256') |
        Where-Object { $_.BaseName -match '^\d+\.\d+\.\d+$' -and (Test-ArtifactPath $_.FullName) } |
        Sort-Object { [version]$_.BaseName } -Descending
    foreach ($record in $records) {
        $prefix = Join-Path $release "FeedLearn-$($record.BaseName)-windows"
        $pair = @("$prefix.zip","$prefix-compact.zip")
        $expected = @(Get-Content -LiteralPath $record.FullName)
        $ok = $expected.Count -eq 2
        for ($i=0; $ok -and $i -lt 2; $i++) {
            $ok = Test-SavedArtifact $pair[$i] $expected[$i]
        }
        if (!$ok) { continue }
        $valid++
        if ($valid -gt 3) {
            foreach ($file in $pair) { Remove-ArtifactFile $file }
            Remove-ArtifactFile $record
        }
    }
}

function Clear-CacheUnit([IO.DirectoryInfo]$Unit, [bool]$Incremental, [bool]$Recent = $false) {
    if (!(Test-ArtifactPath $Unit.FullName)) { return }
    if (!$Incremental) {
        $fingerprint = Join-Path $Unit.FullName 'fingerprint/invoked.timestamp'
        if (![IO.File]::Exists($fingerprint) -or !(Test-ArtifactPath $fingerprint)) { return }
    }
    $files = @(Get-ArtifactFiles $Unit)
    if (!$files.Count) { return }
    foreach ($file in $files) {
        if ($file.IsReadOnly -or $file.Name -match '\.(db(-.*)?|sqlite.*|local|bak|env|pem|key)$') { return }
        if (!$Recent -and $Mode -notin 'full','trim' -and $file.LastWriteTimeUtc -ge $cutoff) { return }
        if ($Incremental) {
            if ($file.Extension -notin '.bin','.lock','.o','.rmeta','.obj','.bc') { return }
        } else {
            $name = [IO.Path]::GetRelativePath($Unit.FullName,$file.FullName).Replace('\','/')
            if ($name -notmatch '^fingerprint/(invoked\.timestamp|((dep|output)-)?(lib|bin|test|example|build|run|bench|proc-macro)-[\w.-]+)$' -and
                $name -notmatch '^out/([\w.-]+/)*[\w.-]+\.(rlib|rmeta|d|exe|dll|a|o|obj|lib|pdb|exp|so|dylib|rs|expr|bc)$') { return }
        }
    }
    foreach ($file in $files) { Remove-ArtifactFile $file }
    Clear-EmptyFolders $Unit
}

function Clear-Profile([IO.DirectoryInfo]$Profile) {
    # Keep Cargo out of the profile while invalidating complete cache units.
    $locks = @()
    try {
        foreach ($name in '.cargo-lock','.cargo-build-lock','.cargo-artifact-lock') {
            $path = Join-Path $Profile.FullName $name
            if (![IO.File]::Exists($path)) { continue }
            if (!(Test-ArtifactPath $path)) { return }
            try { $locks += [IO.File]::Open($path,'Open','Read','None') }
            catch { Write-Warning "Busy profile $Profile"; return }
        }
        if (!$locks.Count) { return }
        $inc = Join-Path $Profile.FullName 'incremental'
        if ([IO.Directory]::Exists($inc) -and (Test-ArtifactPath $inc)) {
            foreach ($unit in ([IO.DirectoryInfo]$inc).EnumerateDirectories()) {
                if ($unit.Name -match '^[\w-]+-[a-z0-9]{10,}$') { Clear-CacheUnit $unit $true }
            }
        }
        if ($level -eq 'expired') { return }
        $build = Join-Path $Profile.FullName 'build'
        if (![IO.Directory]::Exists($build) -or !(Test-ArtifactPath $build)) { return }
        foreach ($crate in ([IO.DirectoryInfo]$build).EnumerateDirectories()) {
            if ($crate.Name -notmatch '^[\w.-]+$' -or $crate.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            $units = @($crate.EnumerateDirectories() | Where-Object {
                $_.Name -match '^[0-9a-f]{16}$' -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
            } | Sort-Object LastWriteTimeUtc -Descending)
            $start = if ($Mode -eq 'full') { 0 } else { 1 }
            for ($i=$start; $i -lt $units.Count; $i++) {
                # Frequent rebuilds of our own packages can exceed the budget in one day.
                $excess = !$KeepWarm -and $level -eq 'pressure' -and $i -ge 2 -and
                    $crate.Name -match '^(feedlearn-(core|pdf|http|native|mobile)|nsh-app-feedlearn-(native|mobile)-[\w-]+)$'
                Clear-CacheUnit $units[$i] $false $excess
            }
        }
    } finally { foreach ($lock in $locks) { $lock.Dispose() } }
}

function Clear-CargoCaches {
    if (Get-Process -Name cargo,rustc,nsh,'nsh-app-*' -ErrorAction SilentlyContinue) {
        Write-Warning 'Build in progress. Skipping Cargo caches.'
        return
    }
    $cutoff = [datetime]::UtcNow.AddDays($(if ($KeepWarm) {-14} else {-7}))
    foreach ($target in '.tools/cache','.tools/cache/aarch64-linux-android','.tools/compact','.tools/pdf062/target',
        'target','apps/desktop/target','apps/desktop/ext/feedlearn-native/target') {
        $base = Join-Path $artifactRoot $target
        $tag = Join-Path $base 'CACHEDIR.TAG'
        if (![IO.File]::Exists($tag) -or !(Test-ArtifactPath $tag) -or
            (Get-Content -LiteralPath $tag -First 1) -ne 'Signature: 8a477f597d28d172789f06886806bc55') { continue }
        foreach ($name in 'debug','release','describe','runner') {
            $dir = Join-Path $base $name
            if ([IO.Directory]::Exists($dir) -and (Test-ArtifactPath $dir)) { Clear-Profile $dir }
        }
    }
}

$removed = 0L
$count = 0
$incomplete = $false
$mutex = [Threading.Mutex]::new($false,'Local\FeedLearnWorkspaceCleanup')
try {
    try { $entered = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $entered = $true }
    if (!$entered) { Write-Warning 'Another cleanup is running'; return }
    if ($Mode -ne 'quick') {
        $before = Measure-WorkspaceBytes $artifactRoot
        $level = Get-StorageLevel $before
        Write-Host ('Workspace {0:N2} GiB | {1}' -f ($before/1GB),$level)
        if ($incomplete) { Write-Warning 'Size estimate incomplete' }
        if ($level -eq 'pressure') { Write-Warning 'Workspace >= 60 GiB. Review retained data and caches.' }
    }
    if ($Mode -eq 'status') { return }
    Clear-CompletedRuns
    if ($Mode -ne 'quick') {
        Clear-VerifiedPackages
        if ($Mode -in 'deep','trim','full') { $level = 'deep' }
        if ($level -ne 'normal') { Clear-CargoCaches }
    }
    Write-Host ('Cleanup {0} | {1} files | {2:N2} MiB removed' -f $Mode,$count,($removed/1MB))
    if ($removed -and $Mode -ne 'quick') {
        Write-Host ('Estimated remaining {0:N2} GiB' -f (($before-$removed)/1GB))
    }
} finally {
    if ($entered) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
