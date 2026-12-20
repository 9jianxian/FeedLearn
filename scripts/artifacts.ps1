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
        if ($Name -match '^FeedLearn-\d+\.\d+\.\d+-windows(-compact)?/(FeedLearn/)?(FeedLearn\.exe|nsh/(app\.json|capabilities\.json|bundle\.nshc|icon\.ico|assets/icon\.svg))$') { return 'copy' }
    } else {
        if ($Name -match '^((seed|out|err)\.log|metrics\.json|shots/[^/]+\.png)$') { return 'report' }
        # Only the seeded benchmark library in a new per-run directory. No sidecars or backups.
        if ($Name -eq 'data/feedlearn.db' -or $Name -match '^data/(notes/([甲乙]/同名\.md|other\.pdf)|outside/不应导入\.md)$') { return 'fixture' }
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
