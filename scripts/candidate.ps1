#requires -Version 7.0
# Offline, local-only candidate. No Git writes and no remote publishing.
[CmdletBinding()]
param([switch]$ReleaseChecks,[switch]$SkipBridge,[switch]$Prepare,[switch]$Resume,[switch]$Device,
      [ValidatePattern('^[0-9A-F]{16}$')][string]$WindowsStage,
      [ValidatePattern('^\d+\.\d+\.\d+(-rc\.\d+)?$')][string]$Previous='1.0.0-rc.2')
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot/artifacts.ps1"
. "$PSScriptRoot/validation/inputs.ps1"
$savedEnv=Get-LocalVariables
try {
    . "$PSScriptRoot/local.ps1" -InspectOnly
    $buildEnvironment=Get-VerificationEnvironment
} finally { Restore-LocalVariables $savedEnv }
$pc=Get-Content apps/desktop/nsh.json -Raw | ConvertFrom-Json
$phone=Get-Content apps/android/nsh.json -Raw | ConvertFrom-Json
$version=$pc.version
$versionPattern=if ($ReleaseChecks) {'^\d+\.\d+\.\d+(-rc\.[1-9]\d*)?$'}else{'^\d+\.\d+\.\d+-rc\.[1-9]\d*$'}
if ($version -cnotmatch $versionPattern -or $version -cne $phone.version -or
    $pc.build -ne $phone.build -or $pc.id -cne $phone.id) { throw 'Expected matching candidate version, ID and build' }
if ((Get-FileHash apps/desktop/icon.svg).Hash -ne (Get-FileHash apps/android/icon.svg).Hash) { throw 'App icons differ' }
$prefix="FeedLearn-$version"
$parent=[IO.Directory]::CreateDirectory("$PWD/.tools/candidates").FullName
if (!(Test-ArtifactPath $parent)) { throw 'Unsafe candidate directory' }
$output=[IO.Directory]::CreateDirectory("$PWD/release").FullName
if (!(Test-ArtifactPath $output)) { throw 'Unsafe release directory' }
if (Get-ChildItem -LiteralPath $output -File -Filter "$prefix-*") { throw 'This candidate already exists. Keep it intact and increment the version.' }
$lock=[IO.File]::Open("$parent/build.lock",'OpenOrCreate','ReadWrite','None')
try {
function Get-SourceInputs {
    $paths=@(git -c core.quotePath=false ls-files --cached --others --exclude-standard -- apps crates fixtures Cargo.lock Cargo.toml LICENSE THIRD-PARTY-NOTICES.txt scripts/bench scripts/android-certificate.sha256)
    if ($LASTEXITCODE -or !$paths.Count) {throw 'Cannot enumerate build inputs'}
    foreach($path in ($paths|Sort-Object -Unique)) {
        if ($path -like '*.md' -and $path -notlike 'fixtures/*') {continue}
        if (Test-Path -LiteralPath $path -PathType Leaf) { $path+' '+(Get-FileHash -LiteralPath $path).Hash }
    }
}
function Get-InputDigest([string[]]$Lines) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(($lines -join [char]10))))
}
function Get-SourceFingerprint { Get-InputDigest @(Get-SourceInputs) }
$sourceInputs=@(Get-SourceInputs)
$source=Get-InputDigest $sourceInputs
$windowsSource=$source
$stage=Join-Path $parent "$version-$($source.Substring(0,16))"
if ($WindowsStage) {
    if (!$Resume) {throw 'Windows stage requires explicit resume'}
    $stage=Join-Path $parent "$version-$WindowsStage"
    if (!(Test-ArtifactPath $stage) -or !(Test-ArtifactPath "$stage/inputs.txt")) {throw 'Unsafe inputs'}
    $priorInputs=@(Get-Content -LiteralPath "$stage/inputs.txt")
    $windowsSource=Get-InputDigest $priorInputs
    if ($windowsSource.Substring(0,16) -cne $WindowsStage) {throw 'Invalid Windows input list'}
    # Allow only Android view/gesture changes. Keep all shared code, fixtures,
    # locks, version metadata, platform services and existing receipts intact.
    $mobileOnly='^apps/android/[^/]+\.tsx? [0-9A-F]{64}$'
    if (($priorInputs -cnotmatch $mobileOnly) -join [char]10 -cne (($sourceInputs -cnotmatch $mobileOnly) -join [char]10)) {
        throw 'Windows or shared inputs changed. Build a fresh stage.'
    }
    foreach($step in 'windows','installer'){
        if (!(Test-Path -LiteralPath "$stage/$step.json")) {throw "Missing $step proof"}
    }
}
if ((Test-Path $stage) -and !$Resume) {throw 'Staging already exists. Use -Resume for verified steps.'}
$null=[IO.Directory]::CreateDirectory($stage)
if (!(Test-ArtifactPath $stage)) {throw 'Unsafe stage'}
$files=[IO.Directory]::CreateDirectory("$stage/files").FullName
if (!(Test-ArtifactPath $files)) {throw 'Unsafe file directory'}
if (!$WindowsStage) { $sourceInputs|Set-Content -LiteralPath "$stage/inputs.txt" -Encoding utf8NoBOM }
Write-Host "STAGE $stage"
function Invoke-CandidateStep([string]$Name,[string[]]$Arguments,[string[]]$Files,[string[]]$Scripts) {
    $inputs=@($Scripts | ForEach-Object {
        $path=if ($_ -like '*.tsx') {$_} else {"$_.ps1"}
        (Get-FileHash -LiteralPath "$PSScriptRoot/$path").Hash
    })
    $inputs+=@($buildEnvironment,(Get-InputHash $Arguments))
    $proof="$stage/$Name.json"
    if ($Resume -and (Test-Path -LiteralPath $proof)) {
        $prior=Get-Content -LiteralPath $proof -Raw | ConvertFrom-Json
        $expectedSource=if ($Name -in 'windows','installer') {$windowsSource} else {$source}
        if ($prior.source -ne $expectedSource -or ($inputs -join '') -ne ($prior.inputs -join '') -or
            $prior.log -ne (Get-FileHash "$stage/$Name.log").Hash) {throw "Changed inputs or log: $Name. Start a fresh stage."}
        foreach($path in $Files) {
            if ($prior.hashes.$path -ne (Get-FileHash -LiteralPath $path).Hash) {throw "Staged file changed: $path"}
        }
        Write-Host "REUSE $Name"
        return
    }
    Write-Host "RUN $Name"
    $log="$stage/$Name.log"
    & "$PSHOME/pwsh.exe" -NoProfile -File @Arguments 2>&1 |
        Tee-Object -FilePath $log | ForEach-Object {
            if ($_ -match '^(PASS |VERIFY |Building |✓ Built |Checking |Type checking |WARNING: |FAIL )') { Write-Host $_ }
        }
    if ($LASTEXITCODE) {Get-Content $log -Tail 15; throw "Failed $Name, see $log"}
    $hashes=@{}
    foreach($path in $Files){$hashes[$path]=(Get-FileHash -LiteralPath $path).Hash}
    if ((Get-SourceFingerprint) -ne $source) {throw "Sources changed during $Name"}
    @{source=$source;inputs=$inputs;log=(Get-FileHash $log).Hash;hashes=$hashes} |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $proof
    Write-Host "PASS $Name"
}
$win="$files/$prefix-windows"
$apk="$files/$prefix-android-arm64"
$checks=@('validation/impact','validation/inputs','validation/run','validation/Page.test.tsx','test-workflow','build','local','results','artifacts','verify','desktop','archive-compact','smoke','perf','test-cleanup','cleanup')
Invoke-CandidateStep windows @('scripts/verify.ps1','release','-DeferCleanup','-IsolatedId','-OutputDirectory',$files) @("$win.zip","$win-compact.zip",'.nsh/out/FeedLearn.iss','.nsh/out/FeedLearn.zip') $checks
if ($ReleaseChecks) {
    foreach ($size in '50k','100k') {
        Invoke-CandidateStep "large-$size" @('scripts/perf.ps1','-Dataset',$size,'-TimeoutSeconds','1200') @() @('perf','local','artifacts')
    }
}
Invoke-CandidateStep installer @('scripts/installer.ps1','-Destination',$files) @("$win-setup.exe","$win-setup.zip") @('installer')
$androidChecks=@('local','android','android-signing','results')
$androidArgs=@('scripts/android.ps1','verify','-Signing','Release','-OutputDirectory',$files)
$evidence=Select-String -LiteralPath "$stage/windows.log" -Pattern '^NATIVE ([0-9A-F]{64})$'
if ($evidence.Count -eq 1) {$androidArgs+=@('-NativeDigest',$evidence.Matches[0].Groups[1].Value)}
Invoke-CandidateStep android $androidArgs @("$apk.apk") $androidChecks
if (!$SkipBridge) { Invoke-CandidateStep bridge @('scripts/android.ps1','package','-Signing','Bridge','-OutputDirectory',$files) @("$apk-Bridge.apk") $androidChecks }
Invoke-CandidateStep qa @('scripts/android.ps1','package','-IsolatedId','-OutputDirectory',$files) @("$apk-QA.apk") $androidChecks
if ($Prepare) { Write-Host "PREPARED $files";return }
Invoke-CandidateStep reopen @('scripts/test-windows-upgrade.ps1','-Directory',$files,'-Previous',$Previous) @("$win.zip","$win-compact.zip","release/FeedLearn-$Previous-SHA256.txt") @('test-windows-upgrade','check-minimize')
if ($Device) {
    Invoke-CandidateStep device @('scripts/test-android-upgrade.ps1','upgrade','-Previous',$Previous,'-Apk',"$apk-QA.apk") @("$apk-QA.apk") @('test-android-upgrade')
}
if ((Get-SourceFingerprint) -ne $source) {throw 'Sources changed before final verification'}
& "$PSScriptRoot/finish-candidate.ps1" -Stage $stage -WindowsFingerprint $windowsSource -SkipBridge:$SkipBridge -ReleaseChecks:$ReleaseChecks -OutputDirectory $output -Fingerprint $source -Device:$Device -Previous $Previous
# Keep the compiled bridge available until both platforms have finished.
& "$PSScriptRoot/cleanup.ps1" auto -KeepWarm
} finally { $lock.Dispose() }
