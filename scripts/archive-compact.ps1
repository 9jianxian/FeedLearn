# Rebuild the compact archive from outputs compiled in the same packaging run.
[CmdletBinding()]
param([string]$OutputDirectory='release')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$dir = 'apps/desktop'
$target = '.tools/compact'
$version = (Get-Content "$dir/nsh.json" -Raw | ConvertFrom-Json).version
$output = New-Item -ItemType Directory -Force -Path $OutputDirectory
$zip = Join-Path $output.FullName "FeedLearn-$version-windows-compact.zip"
$files = @{
    "FeedLearn.exe" = "$target/runner/nsh-app-feedlearn-native-windows-app.exe"
}
# Preserve the complete packaged app, including imported SVG assets.
$resources = (Get-Item '.nsh/out/FeedLearn/nsh').FullName
foreach ($item in Get-ChildItem -LiteralPath $resources -File -Recurse) {
    $relative = [IO.Path]::GetRelativePath($resources, $item.FullName).Replace('\','/')
    if ($relative -ne "edition") { $files["nsh/$relative"] = $item.FullName }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp = Join-Path $output.FullName "$([guid]::NewGuid()).zip"
$archive = [IO.Compression.ZipFile]::Open($temp, 'Create')
try {
    $marker = [IO.StreamWriter]::new($archive.CreateEntry("nsh/edition").Open())
    try { $marker.Write('compact') } finally { $marker.Dispose() }
    foreach ($entry in $files.GetEnumerator()) {
        $source = (Get-Item -LiteralPath $entry.Value).FullName
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $source, $entry.Key) | Out-Null
    }
} finally {
    $archive.Dispose()
}
Move-Item -LiteralPath $temp -Destination $zip -Force
Get-FileHash $zip -Algorithm SHA256
