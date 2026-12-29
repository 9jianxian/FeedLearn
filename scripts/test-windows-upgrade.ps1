#requires -Version 7.0
# Test only extracted copies in a newly created sandbox with a unique app ID.
param([Parameter(Mandatory)][string]$Directory,
      [ValidatePattern('^\d+\.\d+\.\d+(-rc\.\d+)?$')][string]$Previous='1.0.0-rc.2')
$ErrorActionPreference='Stop'
. "$PSScriptRoot/local.ps1"
. "$PSScriptRoot/artifacts.ps1"
. "$PSScriptRoot/check-minimize.ps1"
Initialize-FeedLearnWindowProbe
$app=Get-Content apps/desktop/nsh.json -Raw | ConvertFrom-Json
$root=Join-Path $tools ('tmp/upgrade-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
if (!(Test-ArtifactPath $root)) { throw 'Unsafe probe location' }
Write-Host "Sandbox $root"
function Open-IsolatedCopy([string]$Folder,[bool]$Minimize) {
    $exe=Join-Path $Folder 'FeedLearn.exe'
    if (!(Test-ArtifactPath $exe) -or !$exe.StartsWith($root+'\')) { throw 'Unexpected exe' }
    $manifest=Get-Content "$Folder/nsh/app.json" -Raw | ConvertFrom-Json
    if ($manifest.id -ne $id) { throw 'Not a test copy' }
    $process=Start-Process -FilePath $exe -WorkingDirectory $Folder -PassThru -WindowStyle Hidden -Environment @{APPDATA=$roaming;LOCALAPPDATA=$local}
    try {
        for ($i=0;$i -lt 120;$i++) {
            if ($process.HasExited) {throw 'Early exit'}
            $window=[FeedLearnWindowProbe]::Find($process.Id)
            if ($window -ne [IntPtr]::Zero -and (Test-Path "$db-wal")) {break}
            Start-Sleep -Milliseconds 160
        }
        if ($window -eq [IntPtr]::Zero -or !(Test-Path "$db-wal")) {throw 'No test window or open library'}
        Start-Sleep -Milliseconds 900
        if ($Minimize) {
            [void][FeedLearnWindowProbe]::Minimize($window)
            Start-Sleep -Milliseconds 700
            if (![FeedLearnWindowProbe]::OnTaskbar($window)) {throw 'Not minimized'}
        }
        if (![FeedLearnWindowProbe]::RequestClose($window) -or !$process.WaitForExit(10000) -or $process.ExitCode) {
            throw 'Packaged app did not exit cleanly'
        }
    } finally {
        if (!$process.HasExited) { $process.Kill(); $process.WaitForExit() }
        $process.Dispose()
    }
    cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $db --migrated
    if ($LASTEXITCODE) {throw 'Lost favorite or note'}
    Write-Host "PASS $edition $($manifest.version) clean exit, minimized=$Minimize, library verified"
}
foreach ($edition in 'standard','compact') {
    $suffix=if ($edition -eq 'compact') {'-compact'}else{''}
    $id=$app.id+'.test'+[guid]::NewGuid().ToString('N')
    $base=Join-Path $root $edition
    $roaming=Join-Path $base 'roaming'
    $local=Join-Path $base 'local'
    $null=New-Item -ItemType Directory -Path "$roaming/$id",$local
    @{'feedlearn.desktop.v1'='{"close":"quit"}';'nsh.window:main'='{"mode":"normal","bounds":{"origin":{"x":80,"y":60},"size":{"width":946,"height":732}}}'} |
        ConvertTo-Json -Compress | Set-Content "$roaming/$id/storage.json" -Encoding utf8NoBOM
    foreach($v in $Previous,$app.version) {
        $file="FeedLearn-$v-windows$suffix.zip"
        $archive=if ($v -eq $Previous) {"release/$file"} else {Join-Path $Directory $file}
        if ($v -eq $Previous) {
            $hash=(Get-FileHash -LiteralPath $archive).Hash
            if (!(Select-String -LiteralPath "release/FeedLearn-$v-SHA256.txt" -Pattern "^$hash\s+\*?$([regex]::Escape($file))$" -Quiet)) {throw 'Previous ZIP differs'}
        }
        # A handle to the old image can outlast process exit on Windows.
        # Retry only transient IO/access errors inside this synthetic copy.
        for ($attempt=0;;$attempt++) {
            try {
                Expand-Archive -LiteralPath $archive -DestinationPath "$base/app" -Force -ErrorAction Stop
                break
            } catch {
                $reason=$_.Exception.GetBaseException()
                if ($attempt -ge 5 -or $v -eq $Previous -or
                    ($reason -isnot [UnauthorizedAccessException] -and $reason -isnot [IO.IOException])) { throw }
                Start-Sleep -Milliseconds 800
            }
        }
        $folder=if ($suffix) {"$base/app"}else{"$base/app/FeedLearn"}
        $meta=Get-Content "$folder/nsh/app.json" -Raw | ConvertFrom-Json
        if ($meta.id -ne $app.id -or $meta.version -ne $v -or $meta.dataDir) {throw 'Unexpected package metadata'}
        $meta.id=$id
        $meta | ConvertTo-Json -Depth 20 -Compress | Set-Content "$folder/nsh/app.json" -Encoding utf8NoBOM
        $db="$folder/library/feedlearn.db"
        if ($v -eq $Previous) {
            $null=New-Item -ItemType Directory "$folder/library"
            cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $db --seed-legacy
            if ($LASTEXITCODE) {throw 'Failed to seed library'}
        }
        Open-IsolatedCopy $folder ($v -ne $Previous)
    }
    Open-IsolatedCopy $folder $false
    $settings=Get-Content "$roaming/$id/storage.json" -Raw | ConvertFrom-Json
    $placement=$settings.'nsh.window:main' | ConvertFrom-Json
    if ($placement.mode -ne 'normal' -or $placement.bounds.origin.x -ne 80 -or $placement.bounds.origin.y -ne 60 -or
        $placement.bounds.size.width -ne 946 -or $placement.bounds.size.height -ne 732) {throw 'Normal bounds not retained'}
    Write-Host "PASS $edition $Previous -> $v restart, placement $($settings.'nsh.window:main')"
}
