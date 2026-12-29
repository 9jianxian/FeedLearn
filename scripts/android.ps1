param(
    [ValidateSet('test','package','verify')]
    [string] $Action = 'test',
    [switch] $IsolatedId,
    [string] $OutputDirectory,
    [string] $Filter,
    [string] $NativeDigest,
    [ValidateSet('Local','Release','Bridge')]
    [string] $Signing = 'Local'
)
$ErrorActionPreference = 'Stop'
if ($Filter -and $Action -ne 'test') {throw '-Filter only supports test'}
if ($NativeDigest -and $Action -ne 'verify') {throw 'Native evidence is for joint verification only'}
if ($IsolatedId -and $Signing -ne 'Local') { throw 'QA uses a separate package ID and the existing test key.' }
. "$PSScriptRoot/android-signing.ps1"
$saved = @{}
foreach ($name in 'USERPROFILE','LIBRARY_PATH','PATH','ANDROID_HOME','ANDROID_NDK_HOME',
    'CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS','CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS',
    'RUSTFLAGS','RUSTUP_HOME','CARGO_HOME','CARGO_TARGET_DIR','CARGO_PROFILE_DEV_DEBUG','CARGO_PROFILE_TEST_DEBUG',
    'NSH_TSC','TEMP','TMP','TMPDIR') {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name)
}
try {
    . "$PSScriptRoot/local.ps1"
    $dir = 'apps/android'
    $manifest = 'apps/desktop/ext/feedlearn-native/Cargo.toml'
    . "$PSScriptRoot/results.ps1"

    # Host tests need neither a connected phone nor Android SDK credentials.
    if ($Action -ne 'package') {
        $log = Join-Path $tools ("tmp/android-"+[guid]::NewGuid().ToString("N"))
        $null = New-Item -ItemType Directory -Path $log
        $count=0
        if ($NativeDigest) {
            cargo test --manifest-path $manifest --locked -- --list *> "$log/list.log"
            if ($LASTEXITCODE) {throw "Native enumeration failed: $log"}
            $count=Get-ReusableNativeCount $NativeDigest "$log/list.log"
        }
        if ($count) {Write-Host "REUSE native from verified desktop run ($count tests)"}
        elseif (!$Filter) {
            cargo fmt --manifest-path $manifest -- --check
            if ($LASTEXITCODE) { exit $LASTEXITCODE }
            cargo clippy --manifest-path $manifest --all-targets --locked -- -D warnings
            if ($LASTEXITCODE) { exit $LASTEXITCODE }
            cargo test --manifest-path $manifest --locked *> "$log/native.log"
            if ($LASTEXITCODE) { Get-Content "$log/native.log" -Tail 30; throw "Native failed: $log" }
            $count = Confirm-TestResults "$log/native.log" cargo @('desktop_to_mobile_and_back_with_active_wal','cancel_and_unsafe_updates_cannot_commit')
        }
        if ($count) {Write-Host "PASS native ($count tests)"}
        nsh check $dir
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        $options=if ($Filter) { @('--filter',$Filter) } else { @() }
        nsh test $dir @options *> "$log/ui.log"
        if ($LASTEXITCODE) { Get-Content "$log/ui.log" -Tail 30; throw "UI failed: $log" }
        $count = Confirm-TestResults "$log/ui.log" nsh
        Write-Host "PASS android ($count tests) | $log"
        if ($Action -eq 'test') { exit 0 }
    }

    # Limit SDK and toolchain changes to this process. Keep the Android debug
    # keystore in an ignored project-local profile, never in the APK output tree.
    $localSdk = Join-Path $tools 'android'
    if (Test-Path "$localSdk/platforms/android-36/android.jar") { $env:ANDROID_HOME = $localSdk }
    if (Test-Path "$localSdk/ndk/30.0.16248370/source.properties") {
        $env:ANDROID_NDK_HOME = "$localSdk/ndk/30.0.16248370"
    }
    $buildTools = Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
    if (!(Test-Path "$buildTools/apksigner.bat")) { throw 'Android build-tools 36.0.0 required' }
    if ($env:JAVA_HOME) { $env:Path = "$env:JAVA_HOME/bin;$env:Path" }
    $env:USERPROFILE = $localSdk
    $sysroot = rustc --print sysroot
    if ((rustc -vV) -match '^host: x86_64-pc-windows-gnu') {
        $env:LIBRARY_PATH = "$sysroot\lib\rustlib\x86_64-pc-windows-gnu\lib\self-contained"
        $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS = '-C link-self-contained=yes'
        Remove-Item Env:RUSTFLAGS -ErrorAction SilentlyContinue
    }
    $env:CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS = '-C link-arg=-Wl,-z,max-page-size=16384'
    # Package the private picker activity and Android platform services from source.
    $java = Join-Path $tools ('tmp/services-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$java/io/feedlearn" -Force | Out-Null
    # Generate the resource symbols the NSH AAR linker needs for the launcher widget.
    & "$buildTools/aapt2.exe" compile --dir "$dir/platform/res" -o "$java/widget-res.zip"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & "$buildTools/aapt2.exe" link --static-lib -I "$env:ANDROID_HOME/platforms/android-36/android.jar" --manifest "$dir/platform/AndroidManifest.xml" --output-text-symbols "$java/R.txt" -o "$java/widget.apk" "$java/widget-res.zip"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $fingerprint = (Get-Content "$PSScriptRoot/android-certificate.sha256" -Raw).Trim().ToUpperInvariant()
    if ($fingerprint -cnotmatch '^[A-F0-9]{64}$') { throw 'Invalid signing fingerprint' }
    'package io.feedlearn; final class ReleaseIdentity { static final String CERTIFICATE = "' + $fingerprint + '"; }' |
        Set-Content "$java/ReleaseIdentity.java" -Encoding ascii
    javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$env:ANDROID_HOME/platforms/android-36/android.jar" -d $java "$java/ReleaseIdentity.java" "$dir/platform/Mobile.java"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    jar --create --file "$java/classes.jar" -C $java io
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    jar --create --file "$dir/.nsh/phone.aar" -C $java classes.jar -C $java R.txt -C "$dir/platform" AndroidManifest.xml -C "$dir/platform" res
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $out = if ($IsolatedId) { '.tools/phone-qa' } elseif ($Signing -eq 'Bridge') { '.tools/android-bridge' } elseif ($Signing -eq 'Release') { '.tools/android-presign' } else { '.tools/android-local' }
    $id = 'io.github.a9jianxian.feedlearn'
    $options = @()
    if ($IsolatedId) {
        $id += '.qa'
        $options = @('--name','FeedLearnQA','--id',$id)
    }
    if ($Signing -eq 'Bridge') { $options = @('--name','FeedLearnBridge') }
    nsh package $dir --target android --abi arm64-v8a --out $out @options
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $apk = @(Get-ChildItem $out -File -Filter '*.apk')
    if ($apk.Count -ne 1) { throw 'Expected one Android APK' }
    $signer = "$buildTools/apksigner.bat"
    $debugId = Get-FeedLearnSigner $signer $apk[0].FullName
    if ($Signing -eq 'Release') {
        $signed = Join-Path $out 'signed/FeedLearn.apk'
        $null = [IO.Directory]::CreateDirectory((Split-Path -Parent $signed))
        # Prepare a separate input before release signing. Re-align the native
        # libraries after adding the license texts and never edit a signed delivery.
        $prepared=Join-Path $java 'with-notices.apk'
        $aligned=Join-Path $java 'aligned.apk'
        Copy-Item -LiteralPath $apk[0].FullName -Destination $prepared
        $archive=[IO.Compression.ZipFile]::Open($prepared,'Update')
        try {
            foreach($name in 'LICENSE','THIRD-PARTY-NOTICES.txt') {
                $entry="assets/licenses/$name"
                $archive.GetEntry($entry)?.Delete()
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Get-Item -LiteralPath $name).FullName,$entry)
            }
        } finally { $archive.Dispose() }
        & "$buildTools/zipalign.exe" -P 16 4 $prepared $aligned
        if ($LASTEXITCODE) { throw 'Android release alignment failed' }
        Invoke-FeedLearnSigning $signer $aligned $signed
        $apk = @(Get-Item -LiteralPath $signed)
    }
    $certificate = Get-FeedLearnSigner $signer $apk[0].FullName
    if ($Signing -eq 'Release' -and ($certificate -eq $debugId -or $certificate -ne (Get-Content -LiteralPath "$PSScriptRoot/android-certificate.sha256" -Raw).Trim())) {
        throw 'Release certificate mismatch'
    }
    # Bridge must still match the pre-RC signing identity when old APKs have been cleaned up.
    if ($Signing -eq 'Bridge' -and $certificate -ne '502470B640EBC65B56E2AD607E9CFE3A903DD6C6E679B9941D774EB306DCB6F6') {
        throw 'Cannot migrate an existing installation with this key.'
    }
    if ($Signing -eq 'Bridge' -or $IsolatedId) {
        $suffix = if ($IsolatedId) { '-QA' } else { '' }
        $previous = "release/FeedLearn-0.37.0-android-arm64$suffix.apk"
        if ((Test-Path -LiteralPath $previous) -and (Get-FeedLearnSigner $signer $previous) -ne $certificate) { throw 'Previous APK signing certificate differs' }
    }
    Write-Host "Certificate SHA-256: $certificate"
    & "$buildTools/apksigner.bat" verify $apk[0].FullName
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & "$buildTools/zipalign.exe" -c -P 16 4 $apk[0].FullName
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    # Check the actual packaged manifest. NSH prefixes numeric package segments.
    $config = Get-Content -LiteralPath "$dir/nsh.json" -Raw | ConvertFrom-Json
    $badging = & "$buildTools/aapt.exe" dump badging $apk[0].FullName
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $expected = "package: name='$id' versionCode='$($config.build)' versionName='$($config.version)'"
    if (!$badging[0].StartsWith($expected) -or $badging -notcontains "native-code: 'arm64-v8a'") {
        throw 'Wrong package ID, version or ABI'
    }
    $tree = & "$buildTools/aapt.exe" dump xmltree $apk[0].FullName AndroidManifest.xml
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    if (!($tree -match '"io\.feedlearn\.Mobile"') -or ($badging -match 'MANAGE_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE')) {
        throw 'Check private document picker or storage permissions'
    }
    foreach ($component in @('io.feedlearn.Mobile$ReadingWidget','io.feedlearn.Mobile$OpenDocument','android.intent.action.SEND')) {
        if (!($tree -match [regex]::Escape('"' + $component + '"'))) { throw "Missing Android component: $component" }
    }
    foreach ($permission in @('POST_NOTIFICATIONS','REQUEST_INSTALL_PACKAGES')) {
        if (!($tree -match ('"android\.permission\.' + $permission + '"'))) {
            throw "Missing Android permission: $permission"
        }
    }
    if ($badging -match '^application-debuggable') { throw 'Unexpected debuggable package' }
    if ($OutputDirectory) {
        $suffix = if ($IsolatedId) { '-QA' } elseif ($Signing -eq 'Bridge') { '-Bridge' } elseif ($Signing -eq 'Release') { '' } else { throw 'Local signature cannot be distributed' }
        $name = "FeedLearn-$($config.version)-android-arm64$suffix.apk"
        $destination = Join-Path $OutputDirectory $name
        [IO.File]::Copy($apk[0].FullName,$destination,$false)
        if ((Get-FileHash $destination).Hash -ne (Get-FileHash $apk[0].FullName).Hash) { throw 'Android copy differs' }
    } elseif ($Signing -eq 'Release') {
        $null = [IO.Directory]::CreateDirectory('release/android')
        Copy-Item -LiteralPath $apk[0].FullName -Destination 'release/android/FeedLearn.apk' -Force
    }
    Write-Host $expected
    Get-FileHash -LiteralPath $apk[0].FullName -Algorithm SHA256
} finally {
    foreach ($name in $saved.Keys) {
        [Environment]::SetEnvironmentVariable($name, $saved[$name])
    }
}
