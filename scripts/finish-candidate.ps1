#requires -Version 7.0
# Called by candidate.ps1 after the isolated build and upgrade checks.
param([Parameter(Mandatory)]$Stage,[Parameter(Mandatory)]$OutputDirectory,
      [Parameter(Mandatory)]$Fingerprint,[Parameter(Mandatory)]$WindowsFingerprint,[Parameter(Mandatory)]$Previous,[switch]$Device,[switch]$SkipBridge,[switch]$ReleaseChecks)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/artifacts.ps1"
. "$PSScriptRoot/android-signing.ps1"
$pc=Get-Content apps/desktop/nsh.json -Raw | ConvertFrom-Json
$version=$pc.version
$prefix="FeedLearn-$version"
$stageRoot=[IO.Path]::GetFullPath("$artifactRoot/.tools/candidates")
if (!(Test-ArtifactPath $Stage) -or !(Test-ArtifactPath $OutputDirectory) -or
    [IO.Path]::GetDirectoryName($Stage) -ne $stageRoot -or $OutputDirectory -ne "$artifactRoot\release" -or
    ($version -notmatch '^\d+\.\d+\.\d+-rc\.\d+$' -and !($ReleaseChecks -and $version -match '^\d+\.\d+\.\d+$'))) {throw 'Unexpected candidate location'}
$files=[IO.Path]::GetFullPath("$Stage/files")
$windows="$prefix-windows"
$android="$prefix-android-arm64"
$expected=@("$windows.zip","$windows-compact.zip","$windows-setup.exe","$windows-setup.zip",
            "$android.apk","$android-QA.apk")
if (!$SkipBridge) {$expected+="$android-Bridge.apk"}
$expected=@($expected|Sort-Object)
$actual=@(Get-ChildItem -LiteralPath $files -Force -Name)
if (Compare-Object $expected $actual -CaseSensitive) {throw 'Unexpected delivery file set'}
$proofs=@('windows','installer','android','qa','reopen')
if (!$SkipBridge) {$proofs+='bridge'}
if ($ReleaseChecks) {
    foreach ($size in '50k','100k') {
        $proofs+="large-$size"
        $large=Get-Content -LiteralPath "$Stage/large-$size.log"
        if (!($large -match '^PASS walk 6000 ') -or !($large -match '^Reader shuffle ')) {throw "Missing $size results"}
    }
}
if ($Device) { $proofs+='device' }
$verified=@{}
foreach ($name in $proofs) {
    $proof=Get-Content "$Stage/$name.json" -Raw | ConvertFrom-Json -AsHashtable
    $expectedSource=if ($name -in 'windows','installer') {$WindowsFingerprint} else {$Fingerprint}
    if ($proof.source -ne $expectedSource -or $proof.log -ne (Get-FileHash "$Stage/$name.log").Hash) { throw "Invalid proof: $name" }
    foreach ($file in $proof.hashes.Keys) {
        if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($file)) -eq $files) {
            if ($proof.hashes[$file] -ne (Get-FileHash -LiteralPath $file).Hash) {throw "Changed candidate file: $file"}
            $verified[[IO.Path]::GetFileName($file)]=$proof.hashes[$file]
        }
    }
}
foreach($name in $expected) {
    if (!(Test-ArtifactPath "$files/$name") -or !$verified.ContainsKey($name)) {throw "Unverified file: $name"}
}
$zip=[IO.Compression.ZipFile]::OpenRead("$files/$windows-setup.zip")
try {
    if ($zip.Entries.Count -ne 1 -or $zip.Entries[0].FullName -cne "$windows-setup.exe") { throw 'Wrong installer archive' }
    $stream=$zip.Entries[0].Open()
    try {
        if ((Get-FileHash -InputStream $stream).Hash -ne $verified["$windows-setup.exe"]) {throw 'Archived installer differs'}
    } finally { $stream.Dispose() }
} finally {$zip.Dispose()}
$signer="$artifactRoot/.tools/android/build-tools/36.0.0/apksigner.bat"
$certificates=[ordered]@{}
foreach ($suffix in '','-Bridge','-QA') {
    if ($SkipBridge -and $suffix -eq '-Bridge') {continue}
    $name="$android$suffix.apk"
    $certificates[$name]=Get-FeedLearnSigner $signer "$files/$name"
    $prior="release/FeedLearn-$Previous-android-arm64$suffix.apk"
    if (Test-Path -LiteralPath $prior) {
        if ($certificates[$name] -ne (Get-FeedLearnSigner $signer $prior)) {throw "Upgrade signing mismatch: $name"}
    }
}
if ($certificates["$android.apk"] -ne (Get-Content scripts/android-certificate.sha256 -Raw).Trim() -or
    $certificates["$android.apk"] -eq $certificates["$android-QA.apk"]) { throw 'Wrong distribution certificate' }
$log=Get-Content "$Stage/windows.log"
$androidLog=Get-Content "$Stage/android.log"
function Get-PassedCount($Report,$Step) {
    $result=@($Report | Select-String "^PASS $Step \((\d+) tests\)")
    if ($result.Count -ne 1 -or [int]$result[0].Matches[0].Groups[1].Value -le 0) {throw "Missing suite: $Step"}
    [int]$result[0].Matches[0].Groups[1].Value
}
$counts=[ordered]@{core=Get-PassedCount $log rust; desktop=Get-PassedCount $log headless
    windows=Get-PassedCount $log windows; native=Get-PassedCount $androidLog native; android=Get-PassedCount $androidLog android}
foreach ($gate in 'workflow','walk','visual','preloaded','update','package','smoke','release') {
    if (!($log -match "^PASS $gate( |$)")) {throw "Missing gate: $gate"}
}
$locks=[ordered]@{}
foreach($file in 'Cargo.lock','apps/desktop/nsh.lock','apps/android/nsh.lock','apps/desktop/ext/feedlearn-native/Cargo.lock') {
    $locks[$file]=(Get-FileHash -LiteralPath $file).Hash
}
$changes=@(git status --porcelain)
$head=git rev-parse HEAD
if ($LASTEXITCODE) {throw 'Cannot identify local source revision'}
$schema=[int](Get-ChildItem crates/feedlearn-core/migrations -Filter '*.sql' | Sort-Object Name | Select-Object -Last 1).BaseName
$deviceScope=if ($Device) {'独立 QA 覆盖升级，合成 PDF 与目录重启、暂时离线、移走、恢复、撤权。通过测试提供方注入选择结果，未操作常用版或系统选择器界面。'} else {'本次未执行真机验收。'}
$vmScope='未在独立普通账户执行真实安装。'
$vmLog="$Stage/vm.log"
if (Test-Path -LiteralPath $vmLog) {
    if (!(Test-ArtifactPath $vmLog)) {throw 'Unsafe guest report'}
    $guest=@(Get-Content -LiteralPath $vmLog)
    $prevHash=(Get-FileHash "release/FeedLearn-$Previous-windows-setup.exe").Hash
    $nextHash=$verified["$windows-setup.exe"]
    $required=@("START $($pc.build) VMware guest, non-admin, not an Administrators member",
        "PASS $Previous installed, SHA256 $prevHash, HKCU, Start Menu, identity, version",
        "PASS $Previous window, WAL, clean exit, integrity, schema $schema, six samples, synthetic favorite",
        "PASS $version installed, SHA256 $nextHash, HKCU, Start Menu, identity, version",
        "PASS $version window, WAL, clean exit, integrity, schema $schema, six samples, synthetic favorite",
        'PASS restart with preserved library',
        'PASS uninstall, HKCU and shortcut removed, unchanged library and favorite retained','DONE')
    if (($guest -join [char]10) -cne ($required -join [char]10)) {throw 'Incomplete or mismatched guest report'}
    $vmScope="VMware 独立普通账户从 $Previous 实装并覆盖至 $version，窗口、重开、卸载通过，合成库与收藏保留。"
}
$toolsUsed=[ordered]@{}
foreach ($script in Get-ChildItem "$PSScriptRoot/*.ps1","$PSScriptRoot/android-qa/*","$PSScriptRoot/vm/*.cs","$PSScriptRoot/validation/*" -File | Sort-Object Name) {
    $toolsUsed[$script.Name]=(Get-FileHash -LiteralPath $script.FullName).Hash
}
$manifest=[ordered]@{
    version=$version;build=$pc.build;database=$schema;previous=$Previous;created=(Get-Date -Format o)
    source=[ordered]@{head=$head;dirty=($changes.Count -gt 0);inputsSHA256=$Fingerprint;windowsInputsSHA256=$WindowsFingerprint;locks=$locks;tools=$toolsUsed}
    tests=$counts;verified=$proofs;windowsGuest=$vmScope;androidDevice=$deviceScope;androidCertificateSHA256=$certificates
    windowsAuthenticode=(Get-AuthenticodeSignature "$files/$windows-setup.exe").Status.ToString()
    SHA256=$verified
}
$meta="$prefix-构建清单.json"
$report="$prefix-验收记录.txt"
$sums="$prefix-SHA256.txt"
$manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath "$Stage/$meta" -Encoding utf8NoBOM
@(
    "FeedLearn $version  ·  构建 $($pc.build)  ·  数据库 $schema"
    '本地候选版，未上传或公开发布。'
    "Rust 工作区 $($counts.core) 项，桌面无头 $($counts.desktop) 项，Windows 实窗 $($counts.windows) 项。"
    "Android 界面 $($counts.android) 项，共享原生模块 $($counts.native) 项。测试范围有交叉，未累计。"
    '连续阅读 6000 张，视觉 76 张含关键页面亮暗检查，预载 500 张，更新 10000 张。'
    if ($ReleaseChecks) { '5 万、10 万张合成库连续阅读、搜索和随机往返通过。' }
    if ($androidLog -match '^REUSE native ') { '共享原生套件在桌面阶段实跑，核对 Android 主机用例清单一致后复用。' }
    "Windows 两份 ZIP 的隔离启动、合成库、$Previous 升级、正常与最小化退出、重开通过。"
    '安装器已探测启动和临时目录，核对安装器 ZIP 内容。此次没有在宿主机安装或卸载常用版。'
    "Windows 安装器签名状态为 $($manifest.windowsAuthenticode)。Android 核对包名、版本、签名和 16 KiB 对齐。"
    $vmScope
    $deviceScope
    '更新器通过离线发布清单测试。本轮没有连接真实更新源、用户网盘或重复离线私钥恢复演练。'
) | Set-Content -LiteralPath "$Stage/$report" -Encoding utf8BOM
$expected | ForEach-Object { $verified[$_].ToLowerInvariant()+'  '+$_ } | Set-Content -LiteralPath "$Stage/$sums" -Encoding ascii
# Materialize new files with inherited destination permissions. Never replace
# an earlier artifact. The checksum list is the last file and completion flag.
$created=@()
try {
    foreach ($file in @($expected)+@($meta,$report,$sums)) {
        $from=if ($verified.ContainsKey($file)) {"$files/$file"} else {"$Stage/$file"}
        $to=Join-Path $OutputDirectory $file
        [IO.File]::Copy($from,$to,$false)
        $created+=$to
        if ((Get-FileHash -LiteralPath $to).Hash -ne (Get-FileHash -LiteralPath $from).Hash) { throw "Delivery copy differs: $file" }
    }
    foreach($line in (Get-Content "$OutputDirectory/$sums")) {
        $hash,$file=$line -split '  ',2
        if ($file -notin $expected -or (Get-FileHash "$OutputDirectory/$file").Hash -ne $hash) { throw "Readback failed $file" }
    }
    Save-VerifiedPackages $version @($verified["$windows.zip"],$verified["$windows-compact.zip"])
} catch {
    foreach ($path in $created) {
        if ([IO.Path]::GetDirectoryName($path) -eq $OutputDirectory -and (Test-ArtifactPath $path)) {
            Remove-Item -LiteralPath $path
        }
    }
    throw
}
Write-Host "PASS candidate $version, $($expected.Count) verified files in $OutputDirectory"
