param([switch]$InspectOnly)
# Optional project-local Rust and MinGW, otherwise use the system toolchain.
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root ".tools"
# Reuse compatible Cargo artifacts across the workspace, desktop and staged tests.
# Explicit target directories (e.g. the compact launcher) still take precedence.
if (!$env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR = Join-Path $tools 'cache' }
if (!$env:CARGO_PROFILE_DEV_DEBUG) { $env:CARGO_PROFILE_DEV_DEBUG = '0' }
if (!$env:CARGO_PROFILE_TEST_DEBUG) { $env:CARGO_PROFILE_TEST_DEBUG = '0' }
if (!$env:NSH_TSC -and (Test-Path "$tools/node_modules/.bin/tsc.cmd")) {
    $env:NSH_TSC = "$tools/node_modules/.bin/tsc.cmd"
}
$rust = Join-Path $tools "rustup/toolchains/stable-x86_64-pc-windows-gnu/bin"
if (Test-Path "$rust/cargo.exe") {
    $env:RUSTUP_HOME = "$tools/rustup"
    $env:CARGO_HOME = "$tools/cargo"
    $env:PATH = "$rust;$tools/cargo/bin;$tools/nsh/bin;$env:PATH;$tools/w64devkit/bin"
    $env:RUSTFLAGS = "-C link-self-contained=yes"
    if (!$InspectOnly) { New-Item -ItemType Directory -Force "$tools/tmp" | Out-Null }
    $env:TMP = $env:TEMP = $env:TMPDIR = "$tools/tmp"
}
Set-Location $root
