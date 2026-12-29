# Keep the complete screenshot check independent of the single-page selector.
function Confirm-VisualScreenshots([string]$dir) {
    $shots = @(Get-ChildItem "$dir/shots/*.png" | Where-Object Length -gt 0)
    if ($shots.Count -ne 76) { throw "Expected 76 screenshots, found $($shots.Count)" }
    if ($shots.Name -notcontains 'windows-table-inline.png') { throw "Missing inline table screenshot" }
    if ($shots.Name -notcontains 'windows-about.png') { throw "Missing diagnostics screenshot" }
    # A blank white SVG can still have a correctly laid out Image node.
    Add-Type -AssemblyName System.Drawing
    # Check the actual foreground and background of representative views.
    foreach ($screenName in 'card-dark','detail-dark','general-dark','minimum-detail-top','settings-data','about','card-notes','default-long-title') {
        $bitmap = [Drawing.Bitmap]::new("$dir/shots/windows-$screenName.png")
        try {
            $expected = if ($screenName -eq 'default-long-title') { '1120x800' } else { '890x660' }
            if ("$($bitmap.Width)x$($bitmap.Height)" -ne $expected) { throw "Viewport changed: $screenName" }
            $dark = $light = $total = 0
            for ($y=5; $y -lt $bitmap.Height; $y+=9) {
                for ($x=5; $x -lt $bitmap.Width; $x+=9) {
                    $l = $bitmap.GetPixel($x,$y).GetBrightness()
                    if ($l -lt 0.35) { $dark++ }
                    if ($l -gt 0.7) { $light++ }
                    $total++
                }
            }
            $background = if ($screenName.EndsWith('-dark')) { $dark } else { $light }
            if ($background -lt $total/2 -or [math]::Min($dark,$light) -lt 10) {
                throw "Empty page or incorrect theme: $screenName"
            }
        } finally { $bitmap.Dispose() }
    }
    $bitmap = [System.Drawing.Bitmap]::new("$dir/shots/windows-mermaid-viewer.png")
    try {
        $ink = $paper = 0
        foreach ($x in ([int]($bitmap.Width * 0.44))..([int]($bitmap.Width * 0.56))) {
            foreach ($y in ([int]($bitmap.Height * 0.49))..([int]($bitmap.Height * 0.53))) {
                $pixel = $bitmap.GetPixel($x,$y)
                if ($pixel.GetBrightness() -lt 0.65) { $ink++ }
                if ($pixel.GetBrightness() -gt 0.85) { $paper++ }
            }
        }
        if ($ink -lt 30 -or $paper -lt 100) { throw "Missing Mermaid drawing ($ink ink, $paper paper)" }
    } finally { $bitmap.Dispose() }
}

# Count complete suites, including the native tests reported by NSH.
function Confirm-TestResults([string]$File,[ValidateSet('cargo','nsh')][string]$Kind,[string[]]$Required=@()) {
    $pattern = if ($Kind -eq 'cargo') { 'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored' }
               else { '(\d+) tests?: (\d+) passed, 0 failed' }
    $summaries = @(Select-String -LiteralPath $file -Pattern $pattern)
    $passed = 0
    $skipped = 0
    foreach ($item in $summaries) {
        $groups = $item.Matches[0].Groups
        if ($Kind -eq 'cargo') {
            $passed += [int]$groups[1].Value
            $skipped += [int]$groups[2].Value
        } else {
            $passed += [int]$groups[2].Value
            $skipped += [int]$groups[1].Value - [int]$groups[2].Value
        }
    }
    if ($passed -eq 0) { throw 'zero matching tests or missing result' }
    if (Select-String -LiteralPath $file -Pattern 'test result: FAILED|[1-9]\d* failed\b|^✗ ') {
        throw 'Failed cases in test output'
    }
    if ($skipped -or (Select-String -LiteralPath $file -Pattern 'VISUAL skip|"step"\s*:\s*"skip"')) {
        throw "SKIP detected, results incomplete"
    }
    $lines = Get-Content -LiteralPath $File
    foreach ($case in $Required) {
        if (!($lines | Where-Object {($_ -match '^✓ |^test .+ \.\.\. ok$') -and $_.Contains($case)})) {
            throw "Required test did not pass: $case"
        }
    }
    return $passed
}

# NSH includes Cargo's native tests in the desktop host run. Reuse only
# when Cargo enumerates the exact same test names for the Android host step.
function Get-NativeTestDigest([string[]]$Names) {
    $items=@($Names|Sort-Object -Unique)
    if (!$items.Count -or $items.Count -ne $Names.Count -or
        $items -notcontains 'cross_platform::desktop_to_mobile_and_back_with_active_wal' -or
        $items -notcontains 'cross_platform::cancel_and_unsafe_updates_cannot_commit') {return ''}
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(($items -join [char]10))))
}
function Get-DesktopNativeDigest([string]$Log) {
    $names=@(foreach($line in (Get-Content -LiteralPath $Log)){
        if ($line -match '^✓ Apps[\\/]desktop[\\/]ext[\\/]feedlearn-native[\\/]src[\\/]lib.rs › (.+?)(?: \([\d.]+m?s\))?$') {$Matches[1]}
    })
    Get-NativeTestDigest $names
}
function Get-ReusableNativeCount([string]$Evidence,[string]$ListFile) {
    if ($Evidence -cnotmatch '^[0-9A-F]{64}$') {return 0}
    $names=@(foreach($line in (Get-Content -LiteralPath $ListFile)){if ($line -match '^(.+): test$') {$Matches[1]}})
    if ((Get-NativeTestDigest $names) -ceq $Evidence) {return $names.Count}
    return 0
}
