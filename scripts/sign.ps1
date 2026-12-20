#requires -Version 7.4
# Run separately on a signing machine, only for an approved release archive.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string] $ExpectedSHA256,
    [switch] $Compact,
    [switch] $Sign,
    [ValidatePattern('^[a-fA-F0-9]{40}$')][string] $Thumbprint,
    [uri] $TimestampUrl
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Get-Content "$root/apps/desktop/nsh.json" -Raw | ConvertFrom-Json
$name = "FeedLearn-$($app.version)-windows"
if ($Compact) { $name += '-compact' }
$output = "$root/release/$name-signed.zip"
if (Test-Path -LiteralPath $output) { throw "Refusing to overwrite $output" }
$stage = New-Item -ItemType Directory -Path "$root/.tools/sign-$([guid]::NewGuid().ToString('N'))"
$archive = Join-Path $stage.FullName 'candidate.zip'
Copy-Item -LiteralPath "$root/release/$name.zip" -Destination $archive
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $ExpectedSHA256) {
    throw 'Archive SHA256 does not match the approved build.'
}
$prefix = if ($Compact) { '' } else { 'FeedLearn/' }
$entry = $prefix + 'FeedLearn.exe'
$exe = Join-Path $stage.FullName 'FeedLearn.exe'
$zip = [IO.Compression.ZipFile]::Open($archive, 'Update')
try {
    $executables = @($zip.Entries | Where-Object Name -Like '*.exe')
    if ($executables.Count -ne 1 -or $executables[0].FullName -cne $entry -or
        !$zip.GetEntry($prefix + 'nsh/app.json') -or !$zip.GetEntry($prefix + 'nsh/bundle.nshc')) {
        throw 'Unexpected package layout.'
    }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($executables[0], $exe)
    if ((Get-AuthenticodeSignature -LiteralPath $exe).Status -ne 'NotSigned') {
        throw 'Expected an unsigned executable.'
    }
    if (!$Sign) {
        Write-Host "Verified unsigned input $name ($ExpectedSHA256). No signing requested."
        return
    }
    if (!$Thumbprint -or !$TimestampUrl -or $TimestampUrl.Scheme -notin 'http','https' -or $TimestampUrl.UserInfo) {
        throw 'Provide a code signing certificate thumbprint and an RFC 3161 timestamp URL.'
    }
    $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object Thumbprint -EQ $Thumbprint
    if (!$cert.HasPrivateKey -or !$cert.Verify()) { throw 'No trusted signing certificate available.' }
    $tool = (Get-Command signtool.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $sdk = Get-AuthenticodeSignature -LiteralPath $tool
    if ($sdk.Status -ne 'Valid' -or $sdk.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation(,|$)') {
        throw 'Expected a Microsoft-signed Windows SDK SignTool.'
    }
    & $tool sign /sha1 $Thumbprint /fd SHA256 /tr $TimestampUrl.AbsoluteUri /td SHA256 $exe
    if ($LASTEXITCODE) { throw 'Signing or timestamping failed.' }
    $executables[0].Delete()
    $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $exe, $entry)
} finally {
    $zip.Dispose()
}
$check = Join-Path $stage.FullName 'verify.exe'
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($entry), $check)
} finally {
    $zip.Dispose()
}
& $tool verify /pa /tw $check
if ($LASTEXITCODE) { throw 'Signature verification failed.' }
$signature = Get-AuthenticodeSignature -LiteralPath $check
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $Thumbprint -or
    !$signature.TimeStamperCertificate) { throw 'Publisher or timestamp validation failed.' }
[IO.File]::Move($archive, $output)
Get-FileHash -LiteralPath $output -Algorithm SHA256
