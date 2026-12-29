#requires -Version 7.0
# Run explicitly with -Initialize only when creating the first signing identity.
param([switch]$Initialize)

function Get-FeedLearnSigningHome {
    $homePath = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'FeedLearnSigning'
    if ([IO.Path]::GetFullPath($homePath).StartsWith([IO.Path]::GetFullPath("$PSScriptRoot/../"),[StringComparison]::OrdinalIgnoreCase)) {
        throw 'The keystore must be outside the project.'
    }
    if ((Test-Path -LiteralPath $homePath) -and ((Get-Item -LiteralPath $homePath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Linked signing directory' }
    return $homePath
}

function New-FeedLearnSigningKey {
    $dir = Get-FeedLearnSigningHome
    if (Test-Path -LiteralPath $dir) { throw 'Signing home exists. Refusing to replace any key.' }
    $null = Get-Command keytool.exe -ErrorAction Stop
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $access = [Security.AccessControl.DirectorySecurity]::new()
    $access.SetAccessRuleProtection($true,$false)
    $access.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($dir),$access)
    $random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(36)
    $prior = $env:FEEDLEARN_SIGNING_SESSION
    try {
        $sealed = [Security.Cryptography.ProtectedData]::Protect($random,$null,'CurrentUser')
        [IO.File]::WriteAllBytes("$dir/password.dpapi",$sealed)
        $env:FEEDLEARN_SIGNING_SESSION = [Convert]::ToBase64String($random)
        & keytool.exe -genkeypair -keystore "$dir/android.p12" -storetype PKCS12 -alias feedlearn -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 12000 -dname 'CN=FeedLearn' -storepass:env FEEDLEARN_SIGNING_SESSION -noprompt
        if ($LASTEXITCODE) {throw 'Signing key generation failed'}
        & keytool.exe -exportcert -alias feedlearn -keystore "$dir/android.p12" -storepass:env FEEDLEARN_SIGNING_SESSION -file "$dir/android.cer"
        if ($LASTEXITCODE) {throw 'Certificate export failed'}
        Write-Host "Signing home: $dir"
        Write-Host "Certificate SHA-256: $((Get-FileHash -LiteralPath "$dir/android.cer").Hash)"
    } finally {
        [Array]::Clear($random,0,$random.Length)
        $env:FEEDLEARN_SIGNING_SESSION = $prior
    }
}

function Get-FeedLearnSigner([string]$Signer,[string]$Apk) {
    $lines = & $Signer verify --verbose --print-certs $Apk
    if ($LASTEXITCODE) {throw 'APK verification failed'}
    $fingerprints = @($lines | Where-Object {$_ -match '^Signer #\d+ certificate SHA-256 digest: '})
    if ($fingerprints.Count -ne 1 -or $fingerprints[0] -notmatch ': ([a-fA-F0-9]{64})$') {throw 'Expected one signing certificate'}
    return $Matches[1].ToUpperInvariant()
}

function Invoke-FeedLearnSigning([string]$Signer,[string]$InputApk,[string]$OutputApk) {
    $dir = Get-FeedLearnSigningHome
    foreach ($part in 'android.p12','android.cer','password.dpapi') {
        $entry = Get-Item -LiteralPath "$dir/$part" -Force -ErrorAction Stop
        if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link in signing directory'}
    }
    $expected = (Get-FileHash -LiteralPath "$dir/android.cer").Hash
    $prior = $env:FEEDLEARN_SIGNING_SESSION
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$dir/password.dpapi"),$null,'CurrentUser')
    try {
        $env:FEEDLEARN_SIGNING_SESSION = [Convert]::ToBase64String($bytes)
        & $Signer sign --ks "$dir/android.p12" --ks-key-alias feedlearn --ks-pass env:FEEDLEARN_SIGNING_SESSION --v4-signing-enabled false --out $OutputApk $InputApk
        if ($LASTEXITCODE) {throw 'Production signing failed'}
    } finally {
        [Array]::Clear($bytes,0,$bytes.Length)
        $env:FEEDLEARN_SIGNING_SESSION = $prior
    }
    if ((Get-FeedLearnSigner $Signer $OutputApk) -ne $expected) {throw 'Unexpected release signing identity'}
}
if ($Initialize) {
    $ErrorActionPreference = 'Stop'
    New-FeedLearnSigningKey
}
