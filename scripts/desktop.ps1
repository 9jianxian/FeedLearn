param(
  [ValidateSet('test','windows','package','compact','check','run')]
  [string] $Action='test'
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/local.ps1"
$dir = "apps/desktop"
switch ($Action) {
    "test" { nsh test $dir }
    # Only the headless host can supply virtual files through app.onPick.
    "windows" { nsh test $dir --target windows --filter reader }
    "check" { nsh check $dir }
    "run" { nsh run $dir --target windows }
    { $_ -in 'package','compact' } {
        $oldLto = $env:CARGO_PROFILE_RUNNER_LTO
        $oldUnits = $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS
        $oldOpt = $env:CARGO_PROFILE_RUNNER_OPT_LEVEL
        try {
            $env:CARGO_PROFILE_RUNNER_LTO="false"
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS="16"
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL="1"
            nsh package $dir --target windows -v
            if ($LASTEXITCODE -ne 0 -or $Action -eq 'package') { exit $LASTEXITCODE }

            # Reuse NSH 0.10.1's generated launcher and bridge, leaving the standard package intact.
            $manifest = "$dir/.nsh/rust-describe/windows-app/Cargo.toml"
            $target = ".tools/compact"
            $env:CARGO_PROFILE_RUNNER_LTO="fat"
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS="1"
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL="z"
            cargo build --manifest-path $manifest --target-dir $target --locked --profile runner --no-default-features --features js,svg,highlight
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        } finally {
            $env:CARGO_PROFILE_RUNNER_LTO = $oldLto
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS = $oldUnits
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL = $oldOpt
        }

        $version = (Get-Content "$dir/nsh.json" -Raw | ConvertFrom-Json).version
        $output = New-Item -ItemType Directory -Force release
        $zip = Join-Path $output.FullName "FeedLearn-$version-windows-compact.zip"
        $files = @{
            "FeedLearn.exe" = "$target/runner/nsh-app-feedlearn-native-windows-app.exe"
            "nsh/app.json" = ".nsh/out/FeedLearn/nsh/app.json"
            "nsh/bundle.nshc" = ".nsh/out/FeedLearn/nsh/bundle.nshc"
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $temp = Join-Path $output.FullName "$([guid]::NewGuid()).zip"
        $archive = [IO.Compression.ZipFile]::Open($temp, 'Create')
        try {
            foreach ($entry in $files.GetEnumerator()) {
                $source = (Get-Item -LiteralPath $entry.Value).FullName
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $source, $entry.Key) | Out-Null
            }
        } finally {
            $archive.Dispose()
        }
        Move-Item -LiteralPath $temp -Destination $zip -Force
        Get-FileHash $zip -Algorithm SHA256
    }
}
exit $LASTEXITCODE
