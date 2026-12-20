#requires -Version 7.0
$ErrorActionPreference='Stop'
. "$PSScriptRoot/../local.ps1"
$null=New-Item -ItemType Directory -Force .tools/pdf062
$oldTarget = $env:CARGO_TARGET_DIR
try {
    $env:CARGO_TARGET_DIR="$PWD/.tools/pdf062/target"
    $manifest="$PSScriptRoot/Cargo.toml"
    foreach ($name in 'base','pdfium','rust') {
        $features = @()
        if ($name -ne 'base') { $features = @('--features',$name) }
        cargo build --manifest-path $manifest --release --locked @features
        if ($LASTEXITCODE) { throw "Build failed for $name" }
        Copy-Item "$env:CARGO_TARGET_DIR/release/probe.exe" ".tools/pdf062/$name.exe"
    }
    python "$PSScriptRoot/compare.py"
    if ($LASTEXITCODE) { throw 'PDF comparison failed' }
} finally {
    $env:CARGO_TARGET_DIR = $oldTarget
}
