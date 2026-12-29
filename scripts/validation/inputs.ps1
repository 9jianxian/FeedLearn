# Relative, case-sensitive paths. No application data, Git writes or dependency downloads.
function Get-InputHash([string[]]$Lines) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(($Lines -join [char]10))))
}
function Get-WorkspaceInputs {
    $names=@(git -c core.quotePath=false ls-files --cached --others --exclude-standard)
    if ($LASTEXITCODE -or !$names.Count) { throw 'Cannot enumerate workspace' }
    $result=[ordered]@{}
    foreach($name in ($names | Sort-Object -Unique)) {
        if ($name -match '^(\.archive|\.tools|release|target)/') {continue}
        if ($name -match '^"|[\r\n]' -or $name -match '(^|/)\.\.(/|$)') {throw 'Unsupported input path'}
        if (Test-Path -LiteralPath $name -PathType Leaf) {
            if (!(Test-ArtifactPath $name)) {throw "Linked input not supported: $name"}
            $result[$name]=(Get-FileHash -LiteralPath $name -ErrorAction Stop).Hash
        }
    }
    $result
}
function Get-PlatformDigest($Inputs,[string]$Scope) {
    $lines=foreach($path in $Inputs.Keys) {
        if ($path -match '\.md$' -and $path -notlike 'fixtures/*') {continue}
        if ($Scope -eq 'candidate') {
            if ($path -notmatch '^(apps/|crates/|fixtures/|Cargo\.(toml|lock)$|scripts/(bench/|android-certificate\.sha256$))') {continue}
        } elseif ($Scope -eq 'workflow') {
            if ($path -notmatch '^scripts/|^apps/.+\.tsx?$') {continue}
        } elseif ($Scope -eq 'cleanup') {
            if ($path -notmatch '^scripts/(artifacts|cleanup|test-cleanup)\.ps1$') {continue}
        } else {
            if ($path -match '^scripts/' -and $path -notmatch '^scripts/(local|results|verify|validation/|artifacts|perf|bench/|desktop|android\.ps1|test-android)') {continue}
            if ($Scope -eq 'desktop' -and $path -match '^apps/android/') {continue}
            if ($Scope -eq 'android' -and $path -match '^apps/desktop/.*\.test\.tsx?$') {continue}
            if ($Scope -eq 'core' -and $path -match '^apps/') {continue}
            if ($Scope -eq 'native' -and $path -match '^apps/' -and $path -notmatch '^apps/desktop/ext/') {continue}
        }
        "$path $($Inputs[$path])"
    }
    Get-InputHash $lines
}
# Keep the caller's normal TEMP for installer probes and avoid accumulating PATH entries.
function Get-LocalVariables {
    $saved=@{}
    foreach($name in 'CARGO_TARGET_DIR','CARGO_PROFILE_DEV_DEBUG','CARGO_PROFILE_TEST_DEBUG','NSH_TSC',
        'RUSTUP_HOME','CARGO_HOME','PATH','RUSTFLAGS','TMP','TEMP','TMPDIR') {
        $saved[$name]=[Environment]::GetEnvironmentVariable($name)
    }
    $saved
}
function Restore-LocalVariables($Saved) {
    foreach($name in $Saved.Keys) {[Environment]::SetEnvironmentVariable($name,$Saved[$name])}
}
function Get-VerificationEnvironment {
    $lines=@($PSVersionTable.PSVersion.ToString(),[Environment]::OSVersion.VersionString,$env:PROCESSOR_ARCHITECTURE)
    foreach($name in 'cargo','rustc','nsh','node','java','javac','git','gcc','ld') {
        $cmd=Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (!$cmd) { $lines+="$name missing"; continue }
        $file=Get-Item -LiteralPath $cmd.Source
        $lines+="$name $($file.FullName) $($file.Length) $($file.LastWriteTimeUtc.Ticks)"
    }
    foreach($name in 'RUSTFLAGS','CARGO_TARGET_DIR','CARGO_HOME','NSH_TSC','JAVA_HOME','ANDROID_HOME','ANDROID_NDK_HOME','CARGO_PROFILE_DEV_DEBUG','CARGO_PROFILE_TEST_DEBUG','RUSTUP_TOOLCHAIN','RUSTC_WRAPPER') {
        $lines+="$name=$([Environment]::GetEnvironmentVariable($name))"
    }
    foreach($file in @($env:NSH_TSC,'.tools/node_modules/typescript/package.json','.tools/node_modules/typescript/lib/tsc.js','.tools/android/platforms/android-36/android.jar','.tools/android/ndk/30.0.16248370/source.properties')) {
        if ($file -and (Test-Path -LiteralPath $file -PathType Leaf)) {$lines+=(Get-FileHash -LiteralPath $file).Hash}
    }
    Get-InputHash $lines
}
function Get-ChangedInputs($Inputs,$Prior) {
    foreach($name in $Inputs.Keys) {
        if ($Inputs[$name] -cne $Prior[$name]) { $name }
    }
    foreach($name in $Prior.Keys) {
        if (!$Inputs.Contains($name)) { $name }
    }
}
function Get-InitialChanges($Inputs) {
    # A local RC may contain months of uncommitted work. Trust it only when
    # the complete input digest and all recorded successful groups agree.
    $version=(Get-Content apps/desktop/nsh.json -Raw|ConvertFrom-Json).version
    $manifest="release/FeedLearn-$version-构建清单.json"
    if ($version -match '^\d+\.\d+\.\d+(-rc\.\d+)?$' -and (Test-Path -LiteralPath $manifest)) {
        try {
            $m=Get-Content -LiteralPath $manifest -Raw|ConvertFrom-Json -AsHashtable
            $missing=@('core','desktop','windows','android','native'|Where-Object { $m.tests[$_] -le 0 })
            if (!$missing.Count -and $m.version -ceq $version -and $m.source.inputsSHA256 -ceq (Get-PlatformDigest $Inputs candidate)) {
                Write-Host "BASE local $version (source verified)"
                foreach($path in $Inputs.Keys) {
                    if ($path -like 'scripts/*' -and $path -notlike 'scripts/pdf-probe/*' -and $path -notlike 'scripts/bench/*' -and $path -notlike '*.sha256' -and
                        $Inputs[$path] -ne $m.source.tools[[IO.Path]::GetFileName($path)]) {$path}
                }
                $deleted=@(git -c core.quotePath=false ls-files --deleted -- scripts)
                if ($LASTEXITCODE) {throw 'Cannot list removed scripts'}
                $deleted
                return
            }
        } catch { Write-Warning "Ignoring unusable local build manifest: $_" }
    }
    Write-Host 'BASE Git HEAD + untracked'
    $names=@(git -c core.quotePath=false diff HEAD --name-only --no-renames --)
    if ($LASTEXITCODE) {throw 'Cannot compare HEAD'}
    $names+=@(git -c core.quotePath=false ls-files --others --exclude-standard)
    if ($LASTEXITCODE) {throw 'Cannot list untracked files'}
    $names | Where-Object {$_ -notmatch '^(\.archive|release|\.tools)/'} | Sort-Object -Unique
}
function Write-VerificationRecord([string]$Path,$Value) {
    $temp=$Path+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
    $json=$Value|ConvertTo-Json -Depth 15 -Compress
    [IO.File]::WriteAllText($temp,$json)
    [IO.File]::Move($temp,$Path,$true)
}
function Read-VerificationRecord([string]$Path) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf) -or !(Test-ArtifactPath $Path)) {return $null}
    try {Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -AsHashtable -ErrorAction Stop}
    catch {Write-Warning "Unreadable record. Rechecking $Path"; return $null}
}

function Get-PageProof([string]$Key,[string]$Log) {
    if ($Key -cnotmatch '^visual/(reader|settings|backup|about|storage|images)$') {return ''}
    $page=$Matches[1]
    $lines=@(Select-String -LiteralPath $Log -Pattern "^PASS page $page \.tools/runs/bench-([a-f0-9]{12})$")
    if ($lines.Count -ne 1) {return ''}
    $id=$lines[0].Matches[0].Groups[1].Value
    $proof=@()
    foreach($theme in 'light','dark') {
        $file="$artifactRoot/.tools/runs/bench-$id/shots/windows-$page-$theme.png"
        if (!(Test-Path -LiteralPath $file -PathType Leaf) -or !(Test-ArtifactPath $file) -or !(Get-Item -LiteralPath $file).Length) {return ''}
        $proof+=(Get-FileHash -LiteralPath $file).Hash
    }
    Get-InputHash $proof
}
function Test-CheckReceipt($Receipt,[string]$Key,[string]$Stamp,[string]$Log) {
    return $Receipt -and $Receipt.status -ceq 'passed' -and $Receipt.key -ceq $Key -and
        $Receipt.stamp -ceq $Stamp -and $Receipt.count -gt 0 -and
        (Test-Path -LiteralPath $Log -PathType Leaf) -and (Test-ArtifactPath $Log) -and
        (Get-FileHash -LiteralPath $Log).Hash -ceq $Receipt.log -and
        ($Key -notlike 'visual/*' -or ($Receipt.images -and (Get-PageProof $Key $Log) -ceq $Receipt.images))
}
function Get-VerificationHistory([string]$Cache) {
    if (!(Test-Path -LiteralPath $Cache) -or !(Test-ArtifactPath $Cache)) {return}
    $items=foreach($entry in Get-ChildItem -LiteralPath $Cache -Filter '*.json' -File) {
        if ($entry.BaseName -notmatch '^[A-F0-9]{64}$') {continue}
        $v=Read-VerificationRecord $entry.FullName
        if ($v.status -eq 'passed') {[pscustomobject]@{check=$v.key;seconds=$v.seconds;count=$v.count;completed=$v.completed}}
    }
    $items|Sort-Object seconds -Descending|Format-Table -AutoSize
}
