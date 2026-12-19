# Optional project-local Rust and MinGW, otherwise use the system toolchain.
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root ".tools"
if (!$env:NSH_TSC -and (Test-Path "$tools/node_modules/.bin/tsc.cmd")) {
    $env:NSH_TSC = "$tools/node_modules/.bin/tsc.cmd"
}
$rust = Join-Path $tools "rustup/toolchains/stable-x86_64-pc-windows-gnu/bin"
if (Test-Path "$rust/cargo.exe") {
    $env:RUSTUP_HOME = "$tools/rustup"
    $env:CARGO_HOME = "$tools/cargo"
    $env:PATH = "$rust;$tools/cargo/bin;$tools/nsh/bin;$env:PATH;$tools/w64devkit/bin"
    $env:RUSTFLAGS = "-C link-self-contained=yes"
    New-Item -ItemType Directory -Force "$tools/tmp" | Out-Null
    $env:TMP = $env:TEMP = $env:TMPDIR = "$tools/tmp"
}
Set-Location $root
