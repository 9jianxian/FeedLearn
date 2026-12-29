#requires -Version 7.0
param([string]$OutputDirectory='release',[switch]$IsolatedId, [switch]$CheckMinimize,[switch]$Preview,[switch]$StandardOnly)
# Check both archives in isolated directories and never launch against the user's library.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot/local.ps1"
$app = Get-Content 'apps/desktop/nsh.json' -Raw | ConvertFrom-Json
$version = $app.version
. "$PSScriptRoot/artifacts.ps1"
if ($CheckMinimize) {
    if (!$IsolatedId) { throw 'Use -IsolatedId for the interactive minimize check.' }
    . "$PSScriptRoot/check-minimize.ps1"
}
$stage = New-TestRunDirectory smoke
$null = New-Item -ItemType Directory -Force -Path $OutputDirectory
if (($Preview -or $StandardOnly) -and (!$IsolatedId -or $OutputDirectory -eq 'release')) {
    throw 'Use an isolated, separate preview output directory'
}
$standard = "$OutputDirectory/FeedLearn-$version-windows.zip"
Copy-Item -LiteralPath '.nsh/out/FeedLearn.zip' -Destination $standard -Force
$hashes = @()
$packages=@($standard)
if (!$StandardOnly) { $packages+="$OutputDirectory/FeedLearn-$version-windows-compact.zip" }
foreach ($zip in $packages) {
    $artifact = Get-Item -LiteralPath $zip
    $dir = Join-Path $stage.FullName $artifact.BaseName
    Expand-Archive -LiteralPath $artifact.FullName -DestinationPath $dir
    $exes = @(Get-ChildItem -LiteralPath $dir -Recurse -File -Filter FeedLearn.exe)
    if ($exes.Count -ne 1) { throw "Missing or duplicate EXE in $zip" }
    $exe = $exes[0]
    $manifest = Get-Content (Join-Path $exe.DirectoryName 'nsh/app.json') -Raw | ConvertFrom-Json
    $bundle = Get-Item (Join-Path $exe.DirectoryName 'nsh/bundle.nshc')
    if (!$bundle.Length -or $manifest.version -ne $version -or $manifest.id -ne $app.id) {
        throw "Invalid metadata or bundle in $zip"
    }
    $edition=if($zip -like '*-compact.zip'){'compact'}else{'standard'}
    if ([IO.File]::ReadAllText("$($exe.DirectoryName)/nsh/edition") -cne $edition) { throw "Wrong update channel in $zip" }
    $launchId = $app.id
    if ($IsolatedId) {
        # NSH uses the manifest id for both the single-instance mutex and the data folder.
        # Only the extracted test copy gets an independent id. Never edit the archive.
        if (!$manifest.singleInstance -or $manifest.dataDir -or $manifest.schemes -or $manifest.fileTypes) {
            throw 'This manifest is not suitable for isolated-id testing.'
        }
        $launchId = "$($app.id).test$([guid]::NewGuid().ToString('N'))"
        $manifest.id = $launchId
        $manifest | ConvertTo-Json -Depth 20 -Compress | Set-Content -LiteralPath (Join-Path $exe.DirectoryName 'nsh/app.json') -Encoding utf8NoBOM
        Write-Host "Isolated application id for extracted test copy: $launchId"
    } elseif (Get-Process -Name FeedLearn -ErrorAction SilentlyContinue) {
        throw 'Close FeedLearn before running the single-instance smoke test.'
    }
    $icon = Get-Item (Join-Path $exe.DirectoryName 'nsh/icon.ico')
    if (!$icon.Length) { throw 'Missing application icon' }
    $svg = Join-Path $exe.DirectoryName 'nsh/assets/icon.svg'
    if (!(Test-Path -LiteralPath $svg) -or (Get-FileHash $svg).Hash -ne (Get-FileHash 'apps/desktop/icon.svg').Hash) {
        throw "Missing or mismatched app artwork in $zip"
    }
    if (Get-ChildItem -LiteralPath $exe.DirectoryName -Filter 'FeedLearn-*.local') {
        throw 'A package must never contain a personal library location'
    }
    if (Test-Path (Join-Path $exe.DirectoryName 'library')) { throw 'Package contains a library' }
    $scenarios=if ($Preview) {'fresh'}else{'readonly','fresh','migrated','portable','selected'}
    foreach ($scenario in $scenarios) {
        $roaming = New-Item -ItemType Directory -Path "$dir/$scenario/roaming"
        $local = New-Item -ItemType Directory -Path "$dir/$scenario/local"
        $db = Join-Path $exe.DirectoryName 'library/feedlearn.db'
        if ($scenario -in 'migrated','selected') {
            $previous = (Resolve-Path -LiteralPath (Join-Path $exe.DirectoryName 'library')).Path
            $dest = [IO.Path]::GetFullPath((Join-Path $dir "before-$scenario"))
            foreach ($path in $previous,$dest) {
                if (!$path.StartsWith($stage.FullName + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Outside test directory' }
            }
            Move-Item -LiteralPath $previous -Destination $dest
        }
        $defaultDb = $db
        if ($scenario -eq 'portable') {
            # A second profile already has its own library. Reopen the migrated
            # portable one, leaving the other profile's database untouched.
            $other = New-Item -ItemType Directory -Path "$($local.FullName)/$launchId/library"
            $otherDb = Join-Path $other.FullName 'feedlearn.db'
            cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $otherDb --seed-legacy
            if ($LASTEXITCODE -or (Test-Path "$otherDb-wal")) { throw 'Failed to seed second profile' }
            $originalHash = (Get-FileHash -LiteralPath $otherDb).Hash
        }
        if ($scenario -eq 'selected') {
            # Simulate a restart with a user-confirmed location from the picker.
            $chosen = (New-Item -ItemType Directory -Path "$dir/用户选择").FullName
            $null = New-Item -ItemType Directory -Path "$chosen/library"
            $db = Join-Path $chosen 'library/feedlearn.db'
            cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $db --seed-legacy
            if ($LASTEXITCODE -or (Test-Path "$db-wal")) { throw 'Failed to seed chosen profile' }
            $bytes = [Text.Encoding]::UTF8.GetBytes($launchId + $env:USERPROFILE)
            $tag = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).Substring(0,16).ToLowerInvariant()
            $chosen | ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $exe.DirectoryName "FeedLearn-$tag.local") -Encoding utf8NoBOM
        }
        $legacy = Join-Path $roaming.FullName $launchId
        $old = Join-Path $legacy 'feedlearn.db'
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $restricted = $false
        $restrictedApp = $false
        try {
            # Simulate a shared, read-only installation. Only touch this extracted
            # test directory. The library and its WAL must live under this profile.
            if ($scenario -eq 'readonly') {
                if (!$exe.DirectoryName.StartsWith($stage.FullName + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected app location' }
                $db = Join-Path $local.FullName "$launchId/library/feedlearn.db"
                icacls.exe $exe.DirectoryName /deny "*$($sid):(WD,AD)" | Out-Null
                if ($LASTEXITCODE) { throw 'Unable to restrict the extracted test copy' }
                $restrictedApp = $true
                try {
                    [IO.File]::WriteAllText((Join-Path $exe.DirectoryName 'write-probe'), 'test')
                    throw 'Application directory is still writable'
                } catch [UnauthorizedAccessException] {}
            }
            if ($CheckMinimize -and $scenario -eq 'fresh') {
                $null = New-Item -ItemType Directory -Path $legacy
                @{ 'feedlearn.desktop.v1' = '{"close":"tray"}' } | ConvertTo-Json -Compress |
                    Set-Content -LiteralPath (Join-Path $legacy 'storage.json') -Encoding utf8NoBOM
            }
            if ($scenario -eq 'migrated') {
                $null = New-Item -ItemType Directory -Path $legacy
                cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $old --seed-legacy
                if ($LASTEXITCODE) { throw 'Legacy fixture creation failed' }
                $before = (Get-FileHash -LiteralPath $old).Hash
                # Deny creating sidecars only in the newly generated test folder.
                icacls.exe $legacy /deny "*$($sid):(WD)" | Out-Null
                if ($LASTEXITCODE) { throw 'Unable to restrict fixture directory' }
                $restricted = $true
                try {
                    [IO.File]::WriteAllText("$legacy/write-probe", 'test')
                    throw 'Fixture still permits journal creation'
                } catch [UnauthorizedAccessException] {}
            }
            # Per-process environment avoids mutating (or blocking on) the caller's profile.
            $proc = Start-Process -FilePath $exe.FullName -WorkingDirectory $exe.DirectoryName -PassThru -WindowStyle Hidden -Environment @{
                APPDATA = $roaming.FullName
                LOCALAPPDATA = $local.FullName
            }
            try {
                $timer = [Diagnostics.Stopwatch]::StartNew()
                while (!(Test-Path -LiteralPath $db) -and !$proc.HasExited -and $timer.Elapsed.TotalSeconds -lt 20) {
                    Start-Sleep -Milliseconds 150
                }
                if ($proc.WaitForExit(1500) -or !(Test-Path -LiteralPath $db)) { throw "Startup failed for $zip" }
                if ($CheckMinimize -and $scenario -eq 'fresh') {
                    Test-FeedLearnMinimize -Child $proc
                }
                if ($scenario -eq 'selected' -and (!(Test-Path "$db-wal") -or (Test-Path $defaultDb))) {
                    throw "Saved library was not opened in $zip"
                }
                if ($scenario -eq 'portable' -and (!(Test-Path "$db-wal") -or (Test-Path "$otherDb-wal") -or
                    (Get-FileHash -LiteralPath $otherDb).Hash -ne $originalHash)) {
                    throw "Did not keep the portable library separate from the local profile in $zip"
                }
                $proc.Refresh()
                $shutdown = 'normal'
                if ($proc.MainWindowHandle -eq [IntPtr]::Zero) {
                    # A non-interactive host may expose no main window handle.
                    # Stop only this test child, then verify committed state including its WAL.
                    $shutdown = 'stopped-test-process-without-window'
                    $proc.Kill()
                    if (!$proc.WaitForExit(10000)) { throw "Unable to stop test process for $zip" }
                } elseif (!$proc.CloseMainWindow() -or !$proc.WaitForExit(10000) -or $proc.ExitCode -ne 0) {
                    throw "Unclean window exit for $zip"
                }
            } finally {
                if (!$proc.HasExited) { $proc.Kill() }
            }
        } finally {
            if ($restrictedApp) {
                icacls.exe $exe.DirectoryName /remove:d "*$sid" | Out-Null
                if ($LASTEXITCODE) { throw 'Unable to restore test copy permissions' }
            }
            if ($restricted) {
                icacls.exe $legacy /remove:d "*$sid" | Out-Null
                if ($LASTEXITCODE) { throw 'Unable to restore fixture directory' }
            }
        }
        if ($scenario -eq 'migrated' -and $before -ne (Get-FileHash -LiteralPath $old).Hash) {
            throw 'Legacy database changed during startup'
        }
        $expected = if ($scenario -in 'fresh','readonly') { '--fresh' } else { '--migrated' }
        cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $db $expected
        if ($LASTEXITCODE) { throw "Database check failed for $zip ($scenario)" }
        Write-Host "Startup verified in $dir ($scenario, $shutdown)"
    }
    $hash = (Get-FileHash -LiteralPath $artifact.FullName -Algorithm SHA256).Hash
    $hashes += $hash
    Write-Host ('ZIP {0} {1:N2} MiB EXE {2:N2} MiB SHA256 {3}' -f $zip,($artifact.Length / 1MB),($exe.Length / 1MB),$hash)
}
Complete-ArtifactRun $stage.FullName 'smoke'
if ($OutputDirectory -eq 'release') { Save-VerifiedPackages $version $hashes }
& "$PSScriptRoot/cleanup.ps1" quick
exit 0
