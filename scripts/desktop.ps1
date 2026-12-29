param(
  [ValidateSet('test','windows','package','compact','check','run')]
  [string] $Action='test',
  [string]$OutputDirectory='release'
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/local.ps1"
$dir = "apps/desktop"
switch ($Action) {
    "test" { nsh test $dir }
    # Only the headless host can supply virtual files through app.onPick.
    "windows" { nsh test $dir --target windows --filter winflow }
    "check" { nsh check $dir }
    "run" { nsh run $dir --target windows }
    { $_ -in 'package','compact' } {
        # Never rebuild over a library left beside a locally launched test binary.
        if ((Test-Path -LiteralPath '.nsh/out/FeedLearn/library') -or
            (Get-ChildItem -LiteralPath '.nsh/out/FeedLearn' -Filter 'FeedLearn-*.local' -ErrorAction SilentlyContinue)) {
            throw 'The package staging directory contains library data or a personal location. Preserve it outside .nsh/out before packaging.'
        }
        $oldLto = $env:CARGO_PROFILE_RUNNER_LTO
        $oldUnits = $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS
        $oldOpt = $env:CARGO_PROFILE_RUNNER_OPT_LEVEL
        try {
            $env:CARGO_PROFILE_RUNNER_LTO="false"
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS="16"
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL="1"
            nsh package $dir --target windows -v
            if ($LASTEXITCODE) { exit $LASTEXITCODE }
            $edition=(Join-Path $PWD '.nsh/out/FeedLearn/nsh/edition')
            [IO.File]::WriteAllText($edition,'standard')
            $archive=[IO.Compression.ZipFile]::Open("$PWD/.nsh/out/FeedLearn.zip",'Update')
            try {
                $archive.GetEntry('FeedLearn/nsh/edition')?.Delete()
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$edition,'FeedLearn/nsh/edition')
                # The compact archive and installer also consume this same resource directory.
                $notices=[IO.Directory]::CreateDirectory("$PWD/.nsh/out/FeedLearn/nsh/licenses")
                foreach($name in 'LICENSE','THIRD-PARTY-NOTICES.txt') {
                    $to=Join-Path $notices.FullName $name
                    Copy-Item -LiteralPath $name -Destination $to -Force
                    $entry="FeedLearn/nsh/licenses/$name"
                    $archive.GetEntry($entry)?.Delete()
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$to,$entry)
                }
            } finally { $archive.Dispose() }
            if ($Action -eq 'package') { exit 0 }

            # Reuse NSH 0.10.1's generated launcher and bridge, leaving the standard package intact.
            $manifest = "$dir/.nsh/rust-describe/windows-app/Cargo.toml"
            $target = ".tools/compact"
            $env:CARGO_PROFILE_RUNNER_LTO="fat"
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS="1"
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL="z"
            # The compact launcher skips NSH's packaging step. Link the same
            # multi-resolution icon as Windows resource 1 into this binary too.
            $icon = (Get-Item '.nsh/out/FeedLearn/nsh/icon.ico').FullName.Replace('\','/')
            $rc = "$target/FeedLearn.rc"
            $null = New-Item -ItemType Directory -Force $target
            "1 ICON `"$icon`"" | Set-Content -LiteralPath $rc -Encoding utf8NoBOM
            $resource = Join-Path (Get-Item $target).FullName 'FeedLearn.res'
            if ((rustc -vV) -match '^host: .*windows-gnu') {
                windres.exe -i $rc -O coff -o $resource
            } else {
                rc.exe /nologo "/fo$resource" $rc
            }
            if ($LASTEXITCODE) { throw 'Failed to compile Windows icon' }
            cargo rustc --manifest-path $manifest --target-dir $target --locked --profile runner --no-default-features --features js,svg,highlight,math -- -C "link-arg=$resource"
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        } finally {
            $env:CARGO_PROFILE_RUNNER_LTO = $oldLto
            $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS = $oldUnits
            $env:CARGO_PROFILE_RUNNER_OPT_LEVEL = $oldOpt
        }

        & "$PSScriptRoot/archive-compact.ps1" -OutputDirectory $OutputDirectory
    }
}
exit $LASTEXITCODE
