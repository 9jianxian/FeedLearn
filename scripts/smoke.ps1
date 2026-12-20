#requires -Version 7.0
param([switch]$IsolatedId)
# Check both archives in isolated directories and never launch against the user's library.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot/local.ps1"
$app = Get-Content 'apps/desktop/nsh.json' -Raw | ConvertFrom-Json
$version = $app.version
$stage = New-Item -ItemType Directory -Path ".tools/smoke-$([guid]::NewGuid().ToString('N'))"
$null = New-Item -ItemType Directory -Force release
$standard = "release/FeedLearn-$version-windows.zip"
Copy-Item -LiteralPath '.nsh/out/FeedLearn.zip' -Destination $standard -Force
foreach ($zip in $standard,"release/FeedLearn-$version-windows-compact.zip") {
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
    $signature = Get-AuthenticodeSignature -LiteralPath $exe.FullName
    Write-Host "Authenticode $($signature.Status)"
    if ($signature.Status -notin 'Valid','NotSigned') { throw "Invalid EXE signature in $zip" }
    foreach ($scenario in 'fresh','migrated') {
        $roaming = New-Item -ItemType Directory -Path "$dir/$scenario/roaming"
        $local = New-Item -ItemType Directory -Path "$dir/$scenario/local"
        $db = Join-Path $local.FullName "$launchId/library/feedlearn.db"
        $legacy = Join-Path $roaming.FullName $launchId
        $old = Join-Path $legacy 'feedlearn.db'
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $restricted = $false
        try {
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
            if ($restricted) {
                icacls.exe $legacy /remove:d "*$sid" | Out-Null
                if ($LASTEXITCODE) { throw 'Unable to restore fixture directory' }
            }
        }
        if ($scenario -eq 'migrated' -and $before -ne (Get-FileHash -LiteralPath $old).Hash) {
            throw 'Legacy database changed during startup'
        }
        cargo run --quiet --locked -p feedlearn-core --example check_smoke -- $db "--$scenario"
        if ($LASTEXITCODE) { throw "Database check failed for $zip ($scenario)" }
        Write-Host "Startup verified in $dir ($scenario, $shutdown)"
    }
    $hash = (Get-FileHash -LiteralPath $artifact.FullName -Algorithm SHA256).Hash
    Write-Host ('ZIP {0} {1:N2} MiB EXE {2:N2} MiB SHA256 {3}' -f $zip,($artifact.Length / 1MB),($exe.Length / 1MB),$hash)
}
exit 0
