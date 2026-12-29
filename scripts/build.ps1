#requires -Version 7.0
# Local artifacts only. Never publish, install or change Git history.
[CmdletBinding()]
param(
    [Parameter(Position=0)][ValidateSet('preview','release')][string]$Mode='preview',
    [ValidateSet('both','windows','android')][string]$Platform='both',
    [switch]$Plan,[switch]$Compact,[switch]$Installer,[switch]$Bridge,
    [switch]$Device,[switch]$Resume,[switch]$Prepare,
    [ValidatePattern('^\d+\.\d+\.\d+(-rc\.\d+)?$')][string]$Previous='1.0.0-rc.3'
)
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if ($Mode -eq 'release') {
    if ($Platform -ne 'both' -or $Compact -or $Installer) {throw 'release already includes both platforms, installer and compact'}
    if ($Device -and $Prepare) {throw 'Use -Device during final verification, not preparation'}
    if ($Plan) {
        Write-Host 'PLAN ONLY release | core, desktop, native, Android, real windows, 76 screenshots, 6000/500/10000, 50k + 100k'
        Write-Host 'Windows standard + compact + installer EXE/ZIP | Android signed + QA'
        if ($Bridge) {Write-Host 'Android Bridge'}
        if (!$Prepare) {
            Write-Host "Upgrade both isolated Windows copies from $Previous, verify SHA256 and certificates"
            if ($Device) {Write-Host 'Android QA device upgrade (requires seeded device)'}
        }
        Write-Host 'Local delivery only. No upload or Git writes.'
        return
    }
    & "$PSScriptRoot/candidate.ps1" -Previous $Previous -Device:$Device -Prepare:$Prepare -Resume:$Resume -SkipBridge:(!$Bridge) -ReleaseChecks
    return
}
if ($Bridge -or $Device -or $Prepare -or $Resume -or $PSBoundParameters.ContainsKey('Previous')) {
    throw 'Preview is local and QA-only. Release options require release mode.'
}
if ($Platform -eq 'android' -and ($Compact -or $Installer)) {throw 'No Windows target selected'}
$windows=$Platform -ne 'android';$mobile=$Platform -ne 'windows'
$steps=@()
if ($windows) {
    $action=if ($Compact) {'compact'}else{'package'}
    $options=@('-IsolatedId','-Preview')
    if (!$Compact) {$options+='-StandardOnly'}
    $steps+=@(
        @{name='Windows portable';command='desktop';options=@($action)},
        @{name='Windows isolated startup';command='smoke';options=$options}
    )
    if ($Installer) {$steps+=@{name='Windows installer + TEMP probe';command='installer';options=@()}}
}
if ($mobile) {
    $steps+=@{name='Android QA APK';command='android';options=@('package','-IsolatedId')}
}
if ($Plan) {
    Write-Host "PLAN ONLY preview $Platform | auto validation first"
    if ($mobile) {Write-Host "Android QA startup test | verify auto -AndroidSmoke"}
    foreach ($step in $steps) {Write-Host "$($step.name) | $($step.command) $($step.options -join ' ')"}
    Write-Host 'Stage privately, verify SHA256, then move to release/preview. No long-term key, device, upload or Git writes.'
    return
}
. "$PSScriptRoot/artifacts.ps1"
. "$PSScriptRoot/validation/inputs.ps1"
$pc=Get-Content apps/desktop/nsh.json -Raw|ConvertFrom-Json
$phone=Get-Content apps/android/nsh.json -Raw|ConvertFrom-Json
if ($pc.version -notmatch '^\d+\.\d+\.\d+(-rc\.\d+)?$' -or $pc.version -cne $phone.version -or $pc.build -ne $phone.build) {
    throw 'Expected matching desktop and mobile versions'
}
$before=Get-WorkspaceInputs
& "$PSScriptRoot/verify.ps1" auto -AndroidSmoke:$mobile
if ($LASTEXITCODE) {throw 'Verification failed'}
foreach($dir in '.tools','.tools/candidates','release','release/preview') {
    $null=[IO.Directory]::CreateDirectory("$PWD/$dir")
    if (!(Test-ArtifactPath $dir)) {throw 'Unsafe output path'}
}
$lock=[IO.File]::Open("$PWD/.tools/candidates/build.lock",'OpenOrCreate','ReadWrite','None')
try {
    $dest=(New-Item -ItemType Directory -Path ".tools/candidates/preview-$([guid]::NewGuid().ToString('N'))").FullName
    if (!(Test-ArtifactPath $dest)) {throw 'Unsafe preview directory'}
    $prefix="FeedLearn-$($pc.version)"
    $expected=@()
    if ($windows) {$expected+="$prefix-windows.zip"}
    if ($Compact) {$expected+="$prefix-windows-compact.zip"}
    if ($Installer) {$expected+=@("$prefix-windows-setup.exe","$prefix-windows-setup.zip")}
    if ($mobile) {$expected+="$prefix-android-arm64-QA.apk"}
    foreach ($step in $steps) {
        if (@(Get-ChangedInputs (Get-WorkspaceInputs) $before).Count) {throw 'Source changed since verification'}
        $params=@($step.options)
        if ($step.command -eq 'installer') {$params+=@('-Destination',$dest)}
        else {$params+=@('-OutputDirectory',$dest)}
        Write-Host "RUN $($step.name)"
        & "$PSHOME/pwsh.exe" -NoProfile -File "$PSScriptRoot/$($step.command).ps1" @params
        if ($LASTEXITCODE) {throw "Failed $($step.name)"}
    }
    if (@(Get-ChangedInputs (Get-WorkspaceInputs) $before).Count) {throw 'Inputs changed while packaging'}
    $final=Join-Path $PWD "release/preview/$($pc.version)-$(Get-Date -Format yyyyMMdd-HHmmss-fff)"
    Complete-PreviewBundle $dest $final $expected
    Write-Host "PASS preview | $final"
} finally { $lock.Dispose() }
