#requires -Version 7.0
# Only for a connected, authorized QA device. The regular app is never targeted.
param([ValidateSet('seed','upgrade','build')][string]$Phase='build',[string]$Apk,
      [ValidatePattern('^\d+\.\d+\.\d+(-rc\.\d+)?$')][string]$Previous='1.0.0-rc.2')
$ErrorActionPreference='Stop'
. "$PSScriptRoot/local.ps1"
. "$PSScriptRoot/android-signing.ps1"
$qa='io.github.a9jianxian.feedlearn.qa'
$fixture='io.feedlearn.qa.migration'
$sdk="$tools/android"
$bt="$sdk/build-tools/36.0.0"
$adb="$sdk/platform-tools/adb.exe"
$android="$sdk/platforms/android-36/android.jar"
$root="$PSScriptRoot/android-qa"
$dir=[IO.Directory]::CreateDirectory("$tools/tmp/qa-"+[guid]::NewGuid().ToString('N')).FullName
function Assert-Command { if ($LASTEXITCODE) { throw "QA command failed ($LASTEXITCODE)" } }
function Send-Fixture([string]$Mode) {
    $out=& $adb shell am broadcast --include-stopped-packages -n 'io.feedlearn.qa.migration/.Fixture\$Control' --es mode $Mode
    Assert-Command
    if (!($out -match 'result=42')) { throw "Provider setup failed: $out" }
}
function Test-Phase([string]$Name) {
    if ($Name -ne 'seed') { & $adb shell am force-stop $qa; Assert-Command }
    if ($Name -eq 'seed') {
        # Instrumentation launches a fresh process. Grant only after that reset.
        & $adb shell am force-stop $qa
        Assert-Command
        $worker=Start-Process -FilePath $adb -WindowStyle Hidden -ArgumentList @('shell','am','instrument','-w','-e','phase','seed',"$fixture/.Probe") -RedirectStandardOutput "$dir/seed.txt" -PassThru
        for ($i=0;$i -lt 50 -and !(& $adb shell pidof $qa);$i++) { Start-Sleep -Milliseconds 120 }
        Send-Fixture grant
        if (!$worker.WaitForExit(30000) -or $worker.ExitCode) { throw 'QA instrument did not finish' }
        $out=Get-Content "$dir/seed.txt"
    } else {
        $out=& $adb shell am instrument -w -e phase $Name "$fixture/.Probe"
        Assert-Command
    }
    if (!($out -match "result=PASS $Name") -or !($out -match 'INSTRUMENTATION_CODE: -1')) { $out; throw "QA failed: $Name" }
    Write-Host "PASS device $Name"
}
if ($Phase -ne 'upgrade') {
    $null=New-Item -ItemType Directory "$dir/classes"
    javac -encoding UTF-8 -source 8 -target 8 -bootclasspath $android -d "$dir/classes" "$root/Fixture.java" "$root/Probe.java"
    Assert-Command
    jar cf "$dir/test.jar" -C "$dir/classes" .
    Assert-Command
    & "$bt/d8.bat" --min-api 26 --lib $android --output $dir "$dir/test.jar"
    Assert-Command
    & "$bt/aapt2.exe" link -I $android --manifest "$root/AndroidManifest.xml" -o "$dir/probe.apk"
    Assert-Command
    jar uf "$dir/probe.apk" -C $dir classes.dex
    Assert-Command
    & "$bt/zipalign.exe" 4 "$dir/probe.apk" "$dir/fixture.apk"
    Assert-Command
    # Conventional SDK debug identity only. Never use the long-term key here.
    & "$bt/apksigner.bat" sign --ks "$sdk/.android/debug.keystore" --ks-pass pass:android --key-pass pass:android "$dir/fixture.apk"
    Assert-Command
    if ((Get-FeedLearnSigner "$bt/apksigner.bat" "$dir/fixture.apk") -ne (Get-FeedLearnSigner "$bt/apksigner.bat" "release/FeedLearn-$Previous-android-arm64-QA.apk")) {throw 'Not the QA identity'}
    if ($Phase -eq 'build') {Write-Host 'PASS fixture build';return}
}
$version = & $adb shell dumpsys package $qa | Select-String 'versionCode=(\d+)'
if ($version.Count -ne 1) {throw 'Need exactly one installed FeedLearnQA package'}
$previousBuild=[int]$version.Matches[0].Groups[1].Value
if ($Phase -eq 'seed') {
    & $adb install --no-incremental -r -t "$dir/fixture.apk"
    Assert-Command
    Test-Phase seed
    Test-Phase restart
    Write-Host "Seeded QA build $previousBuild"
} else {
    $meta=Get-Content apps/android/nsh.json -Raw | ConvertFrom-Json
    if ($previousBuild -ge $meta.build -or !$Apk -or !(Test-Path -LiteralPath $Apk -PathType Leaf)) { throw 'Expected upgrade from an older QA build' }
    $badging=& "$bt/aapt.exe" dump badging $Apk
    Assert-Command
    if (!$badging[0].StartsWith("package: name='$qa' versionCode='$($meta.build)' versionName='$($meta.version)'")) {throw 'Expected current QA package'}
    if ((Get-FeedLearnSigner "$bt/apksigner.bat" $Apk) -ne (Get-FeedLearnSigner "$bt/apksigner.bat" "release/FeedLearn-$Previous-android-arm64-QA.apk")) {throw 'QA identity changed'}
    # Some devices suspend an idle provider. Ping does not create or renew grants.
    & $adb shell am broadcast --include-stopped-packages -n 'io.feedlearn.qa.migration/.Fixture\$Control' --es mode ping
    Assert-Command
    Test-Phase restart
    & $adb install --no-incremental -r $Apk
    Assert-Command
    $installed=& $adb shell dumpsys package $qa
    if (!($installed -match "versionCode=$($meta.build) ")) { throw 'Wrong installed QA version' }
    Test-Phase upgrade
    Send-Fixture offline
    Test-Phase offline
    Send-Fixture move
    Test-Phase moved
    Send-Fixture restore
    Test-Phase restored
    Send-Fixture revoke
    Test-Phase revoked
    & $adb uninstall $fixture
    Assert-Command
    Write-Host "PASS QA upgrade $previousBuild -> $($meta.build)"
}
