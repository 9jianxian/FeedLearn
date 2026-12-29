#requires -Version 7.0
# Compile inside the workspace, then deliver into a normal per-user directory.
# The final EXE must actually reach InitializeSetup with the caller's normal TEMP.
param(
    [Parameter(Mandatory)][string]$Destination,
    [string]$Compiler = '.tools/innosetup-6.7.4/ISCC.exe'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run installer verification in a normal non-elevated terminal.'
}
$meta = Get-Content apps/desktop/nsh.json -Raw | ConvertFrom-Json
$version = $meta.version
$base = "FeedLearn-$version-windows-setup"
$src = (Get-Item .nsh/out).FullName
$iss = Get-Content -LiteralPath "$src/FeedLearn.iss" -Raw
if ($iss -notmatch "(?m)^AppVersion=$([regex]::Escape($version))\r?$" -or
    $iss -notmatch "(?m)^AppId=$([regex]::Escape($meta.id))\r?$" -or
    $iss -notmatch '(?m)^PrivilegesRequired=lowest\r?$' -or
    $iss -match '(?i)function\s+InitializeSetup') {throw 'Unexpected Windows staging metadata'}
$stage = (New-Item -ItemType Directory -Path (Join-Path .tools ("installer-"+[guid]::NewGuid().ToString("N")))).FullName
$bundle = Join-Path $stage FeedLearn
$release = [IO.Path]::GetFullPath($Destination)
Expand-Archive -LiteralPath "$src/FeedLearn.zip" -DestinationPath $stage
if (!(Test-Path "$bundle/FeedLearn.exe") -or (Test-Path "$bundle/library")) {throw 'Bad installer input'}
function Get-BundleManifest([string]$Folder) {
    Get-ChildItem -File -Force -Recurse -LiteralPath $Folder | ForEach-Object {
        if ($_.Extension -in '.db','.local','.log') {throw 'Unexpected data'}
        [IO.Path]::GetRelativePath($Folder,$_.FullName)+' '+(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
}
$files = Get-BundleManifest $bundle
if (Compare-Object $files (Get-BundleManifest "$src/FeedLearn")) {throw 'Package contents differ'}
$probe = @'

function InitializeSetup(): Boolean;
var
  I: Integer;
begin
  Result := True;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), '/FEEDLEARNPROBE') = 0 then
    begin
      Result := False;
      if DirExists(ExpandConstant('{tmp}')) then
        Log('FeedLearn setup temporary directory ready');
      Exit;
    end;
end;
'@
[IO.File]::WriteAllText("$bundle/nsh/edition",'setup')
($iss.Replace('CloseApplications=force','CloseApplications=yes') + $probe) |
    Set-Content "$stage/FeedLearn.iss" -Encoding utf8BOM
& $Compiler /Qp "/O$stage" "/F$base" "$stage/FeedLearn.iss" *> "$stage/compile.log"
if ($LASTEXITCODE) {Get-Content "$stage/compile.log" -Tail 10; exit $LASTEXITCODE}

$dir = [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($Destination)).FullName
$setup = Join-Path $dir "$base.exe"
# Create a fresh file under the recipient directory's inherited permissions.
# Renaming a file on the same volume can retain the workspace's low label.
[IO.File]::Copy("$stage/$base.exe",$setup,$false)
if ((Get-FileHash $setup).Hash -ne (Get-FileHash "$stage/$base.exe").Hash) {throw 'Installer copy differs'}
$log = Join-Path $stage 'startup.log'
$process = Start-Process -FilePath $setup -ArgumentList @('/SP-','/FEEDLEARNPROBE',('/LOG="'+$log+'"')) -PassThru -WindowStyle Hidden
if (!$process.WaitForExit(20000)) {
    $null = $process.CloseMainWindow()
    if (!$process.WaitForExit(1500)) {$process.Kill()}
    throw "Setup did not finish the startup check. Check the destination and TEMP permissions. $stage"
}
# InitializeSetup deliberately cancels installation before any user-facing changes.
if (!(Test-Path $log) -or !(Select-String -LiteralPath $log -SimpleMatch 'FeedLearn setup temporary directory ready')) {
    throw "Could not start setup from $dir. Check the file integrity label and TEMP permissions."
}
Compress-Archive -LiteralPath $setup -DestinationPath "$release/$base.zip" -Force
Write-Host "PASS setup startup, $($files.Count) files verified, version $version"
Get-FileHash -LiteralPath $setup -Algorithm SHA256
