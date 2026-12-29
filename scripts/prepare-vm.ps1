#requires -Version 7.0
# Prepare only. The user starts Verify.exe in a disposable VMware guest.
param([Parameter(Mandatory)][string]$Stage,
      [ValidatePattern('^\d+\.\d+\.\d+(-rc\.\d+)?$')][string]$Previous='1.0.0-rc.2')
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot/artifacts.ps1"
$pc=Get-Content apps/desktop/nsh.json -Raw|ConvertFrom-Json
$version=$pc.version
$build=[int]$pc.build
if ($version -cnotmatch '^\d+\.\d+\.\d+(-rc\.\d+)?$' -or $build -le 0) {throw 'Expected a version and positive build'}
$stagePath=(Get-Item -LiteralPath $Stage).FullName
if (!(Test-ArtifactPath $stagePath) -or !(Split-Path $stagePath -Parent).Equals("$PWD\.tools\candidates",[StringComparison]::OrdinalIgnoreCase)) {throw 'Not a local candidate'}
$proof=Get-Content -Raw -LiteralPath "$stagePath/installer.json"|ConvertFrom-Json
$old="FeedLearn-$Previous-windows-setup.exe"
$new="FeedLearn-$version-windows-setup.exe"
$installer=Join-Path $stagePath "files/$new"
$previousHash=(Get-FileHash -LiteralPath "release/$old").Hash
if (!(Select-String -LiteralPath "release/FeedLearn-$Previous-SHA256.txt" -Pattern "^$previousHash\s+\*?$([regex]::Escape($old))$" -Quiet)) {throw 'Previous setup differs'}
$hash=(Get-FileHash -LiteralPath $installer).Hash
$matchesInProof=@($proof.hashes.PSObject.Properties | Where-Object { [IO.Path]::GetFileName($_.Name) -ceq $new })
if ($matchesInProof.Count -ne 1 -or $matchesInProof[0].Value -ne $hash) {throw 'Staged setup differs'}
$checker="$PWD\.tools\cache\debug\examples\check_smoke.exe"
$source=(Get-Content -Raw -LiteralPath "$PSScriptRoot/vm/Verify.cs").Replace('@BUILD@',"$build").Replace('@PREVIOUS@',$Previous).Replace('@VERSION@',$version).Replace('@OLD@',$previousHash).Replace('@NEW@',$hash).Replace('@CHECK@',(Get-FileHash -LiteralPath $checker).Hash)
$box=(New-Item -ItemType Directory -Path ".tools/vm-$build-$([guid]::NewGuid().ToString('N'))").FullName
if (!(Test-ArtifactPath $box)) {throw 'Unsafe destination'}
$kit=(New-Item -ItemType Directory "$box/kit").FullName
$report=(New-Item -ItemType Directory "$box/report").FullName
$source|Set-Content -LiteralPath "$box/Verify.cs" -Encoding utf8BOM
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:x64 "/out:$kit\Verify.exe" "$box\Verify.cs"
if ($LASTEXITCODE) {throw 'VM verifier build failed'}
Copy-Item -LiteralPath "release/$old" -Destination "$kit/previous.exe"
Copy-Item -LiteralPath $installer -Destination "$kit/candidate.exe"
Copy-Item -LiteralPath $checker -Destination $kit
Write-Host "Read-only FeedLearnRC$build -> $kit"
Write-Host "Writable FeedLearnResult$build -> $report"
