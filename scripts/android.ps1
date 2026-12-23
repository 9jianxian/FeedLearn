param(
    [ValidateSet('test','package','verify')]
    [string] $Action = 'test',
    [switch] $IsolatedId
)
$ErrorActionPreference = 'Stop'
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
    $manifest = "$dir/ext/feedlearn-mobile/Cargo.toml"

    # Host tests need neither a connected phone nor Android SDK credentials.
    if ($Action -ne 'package') {
        cargo fmt --manifest-path $manifest -- --check
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        cargo clippy --manifest-path $manifest --all-targets --locked -- -D warnings
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        cargo test --manifest-path $manifest --locked
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        nsh check $dir
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        nsh test $dir
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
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
    $java = Join-Path $dir '.nsh/services'
    New-Item -ItemType Directory -Path "$java/io/feedlearn" -Force | Out-Null
    # Generate the resource symbols the NSH AAR linker needs for the launcher widget.
    & "$buildTools/aapt2.exe" compile --dir "$dir/platform/res" -o "$java/widget-res.zip"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & "$buildTools/aapt2.exe" link --static-lib -I "$env:ANDROID_HOME/platforms/android-36/android.jar" --manifest "$dir/platform/AndroidManifest.xml" --output-text-symbols "$java/R.txt" -o "$java/widget.apk" "$java/widget-res.zip"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$env:ANDROID_HOME/platforms/android-36/android.jar" -d $java "$dir/platform/Mobile.java"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    jar --create --file "$java/classes.jar" -C $java io
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    jar --create --file "$dir/.nsh/phone.aar" -C $java classes.jar -C $java R.txt -C "$dir/platform" AndroidManifest.xml -C "$dir/platform" res
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $out = if ($IsolatedId) { '.tools/phone-qa' } else { 'release/android' }
    $id = 'io.github.a9jianxian.feedlearn'
    $options = @()
    if ($IsolatedId) {
        $id += '.qa'
        $options = @('--name','FeedLearnQA','--id',$id)
    }
    nsh package $dir --target android --abi arm64-v8a --out $out @options
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $apk = @(Get-ChildItem $out -File -Filter '*.apk')
    if ($apk.Count -ne 1) { throw 'Expected one Android APK' }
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
    Write-Host $expected
    Get-FileHash -LiteralPath $apk[0].FullName -Algorithm SHA256
} finally {
    foreach ($name in $saved.Keys) {
        [Environment]::SetEnvironmentVariable($name, $saved[$name])
    }
}
