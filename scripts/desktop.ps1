param(
  [ValidateSet('test','windows','package','check','run')]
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
    "package" {
        $env:CARGO_PROFILE_RUNNER_LTO="false"
        $env:CARGO_PROFILE_RUNNER_CODEGEN_UNITS="16"
        $env:CARGO_PROFILE_RUNNER_OPT_LEVEL="1"
        nsh package $dir --target windows -v
    }
}
exit $LASTEXITCODE
