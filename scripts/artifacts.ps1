# Shared by the producers and cleanup.ps1. Never use a path supplied by a receipt.
$artifactRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$artifactMarker = '.feedlearn-complete.json'

function Test-ArtifactPath([string]$Path) {
    $absolute = [IO.Path]::GetFullPath($Path)
    if (!$absolute.StartsWith($artifactRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { return $false }
    while ($absolute) {
        if ([IO.File]::GetAttributes($absolute) -band [IO.FileAttributes]::ReparsePoint) { return $false }
        $absolute = [IO.Path]::GetDirectoryName($absolute)
    }
    return $true
}

function New-TestRunDirectory([ValidateSet('bench','smoke')] [string]$Kind) {
    $root = Join-Path $artifactRoot '.tools/runs'
    foreach ($parent in (Join-Path $artifactRoot '.tools'), $root) {
        if (![IO.Directory]::Exists($parent)) { $null = New-Item -ItemType Directory -Path $parent }
        if (!(Test-ArtifactPath $parent)) { throw 'Unsafe test workspace' }
    }
    $id = [guid]::NewGuid().ToString('N')
    if ($Kind -eq 'bench') { $id = $id.Substring(0,12) }
    return New-Item -ItemType Directory -Path (Join-Path $root "$Kind-$id")
}

function Get-ArtifactFiles([IO.DirectoryInfo]$Directory) {
    foreach ($item in $Directory.EnumerateFileSystemInfos()) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        if ($item -is [IO.DirectoryInfo]) {
            if ($item.Name -notin '.git','target') { Get-ArtifactFiles $item }
        } else { $item }
    }
}

function Get-RunFileKind([string]$Group, [string]$Name) {
    if ($Group -like 'verify-*') {
        if ($Name -match '^[a-z-]+\.log$') { return 'report' }
    } elseif ($Group -eq 'smoke') {
        if ($Name -notmatch '^FeedLearn-\d+\.\d+\.\d+-windows(?:-compact)?/(.+)$') { return }
        $inside = $Matches[1]
        if ($inside -match '^(FeedLearn/)?(FeedLearn\.exe|dxcompiler\.(dll|LICENSE-(LLVM|MIT|MS)\.txt)|nsh/(app\.json|capabilities\.json|bundle\.nshc|icon\.ico|assets/icon\.svg))$') { return 'copy' }
        # Strictly the synthetic profiles and location written by smoke.ps1.
        if ($inside -match '^fresh/roaming/io\.github\.9jianxian\.feedlearn\.test[0-9a-f]{32}/storage\.json$') { return 'fixture' }
        if ($inside -match '^(before-(migrated|selected)/(feedlearn\.db(-wal|-shm)?|\.feedlearn\.lock)|用户选择/library/\.feedlearn\.lock)$') { return 'fixture' }
        if ($inside -match '^(FeedLearn/)?FeedLearn-[0-9a-f]{16}\.local$' -or
            $inside -match '^((fresh|migrated|portable)/local/io\.github\.9jianxian\.feedlearn(\.test[0-9a-f]{32})?/library|migrated/roaming/io\.github\.9jianxian\.feedlearn(\.test[0-9a-f]{32})?|用户选择/library)/feedlearn\.db(-wal|-shm)?$') { return 'fixture' }
    } else {
        if ($Name -match '^((seed|out|err)\.log|metrics\.json|shots/[^/]+\.png)$') { return 'report' }
        if ($Name -in '.nsh/icon-windows.png','.nsh/windows/icon.ico') { return 'copy' }
        if ($Name -in 'data/illustrated/gallery.md','data/illustrated/reader.png','data/feedlearn.scan/待核对.md') { return 'fixture' }
        # The seeded library and its own SQLite sidecars form a single fixture.
        if ($Name -match '^data/feedlearn\.db(-wal|-shm)?$' -or $Name -match '^data/(notes/([甲乙]/同名\.md|other\.pdf)|outside/不应导入\.md)$') { return 'fixture' }
        if ($Name -match '^((features|bench|ext/feedlearn-native|\.nsh)/.+\.(tsx?|rs|js|toml|lock|json)|[^/]+\.tsx?|icon\.svg|nsh\.lock|(nsh|tsconfig)\.json)$' -or
            $Name -eq '.nsh/rust/hack/.key') { return 'copy' }
    }
}

function Complete-ArtifactRun([string]$Directory, [string]$Group) {
    $base = [IO.Path]::GetFullPath($Directory)
    if (!(Test-ArtifactPath $base)) { throw 'Unsafe run directory' }
    $hashes = @{}
    foreach ($file in Get-ArtifactFiles $base) {
        $name = [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
        if (Get-RunFileKind $Group $name) {
            $hashes[$name] = (Get-FileHash -LiteralPath $file.FullName).Hash
        }
    }
    $record = @{ group=$Group; files=$hashes } | ConvertTo-Json -Compress
    $null = New-Item -ItemType File -Path (Join-Path $base $artifactMarker) -Value $record
}

function Save-VerifiedPackages([string]$Version, [string[]]$Hashes) {
    if ($Version -notmatch '^\d+\.\d+\.\d+$' -or $Hashes.Count -ne 2) { throw 'Invalid package pair' }
    $dir = Join-Path $artifactRoot '.tools/verified-zips'
    if (![IO.Directory]::Exists($dir)) { $null = New-Item -ItemType Directory -Path $dir }
    if (!(Test-ArtifactPath $dir)) { throw 'Unsafe package receipt directory' }
    $path = Join-Path $dir "$Version.sha256"
    if ([IO.File]::Exists($path) -and !(Test-ArtifactPath $path)) { throw 'Unsafe package receipt' }
    Set-Content -LiteralPath $path -Value $Hashes -Encoding ascii
}
