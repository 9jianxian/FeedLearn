#requires -Version 7.0
# Only plans, source inventory and local synthetic receipts. Never invoke a packager.
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot/artifacts.ps1"
. "$PSScriptRoot/results.ps1"
. "$PSScriptRoot/validation/inputs.ps1"
. "$PSScriptRoot/validation/impact.ps1"
$inputs=Get-WorkspaceInputs
$cases=@(Get-TestCatalog $inputs)
$android=Get-AndroidSources $inputs
$script:tested=0
function Assert-Workflow([bool]$Condition,[string]$Description) {
    if (!$Condition) {throw "Workflow check failed: $Description"}
    $script:tested++
}
function Assert-Selection([string[]]$Files,[string[]]$Required,[string]$Forbidden) {
    $mods=@(foreach($path in $Files){Get-Impact $path $android $inputs})
    $checks=@(Get-Checks $mods $cases $Files)
    foreach($name in $Required) {Assert-Workflow ($checks -contains $name) "$Files missing $name"}
    Assert-Workflow (!($checks -match $Forbidden)) "$Files also ran $Forbidden"
}
Assert-Workflow ($android.Contains('apps/desktop/reader.ts') -and $android.Contains('apps/shared/position.ts')) 'mobile dependencies'
foreach($module in $moduleTests.Keys) {
    $jobs=@(Get-Checks $module $cases @())
    Assert-Workflow ($jobs.Count -ge 1 -and $jobs[0] -eq 'quick') $module
}
Assert-Selection 'docs/README.md' 'quick' '^(?!quick$)'
Assert-Selection 'LICENSE' @('quick','workflow') 'desktop|android|core|windows'
Assert-Selection 'THIRD-PARTY-NOTICES.txt' @('quick','workflow') 'desktop|android|core|windows'
Assert-Selection 'apps/android/Gestures.ts' @('types-android','android/Android reading edges','android/Android library swipes','android/returning to an unfinished') 'desktop|core|windows|native|visual|mixed'
Assert-Selection 'apps/android/Library.tsx' 'android/Android library swipes' 'desktop|core|windows|native'
Assert-Selection 'apps/desktop/features/reader/BookLayout.tsx' @('desktop/context reading jumps','android/Android context reading') 'core|windows|native'
Assert-Selection 'apps/desktop/features/reader/readingSwipe.ts' @('desktop/context reading jumps','android/Android reading edges','android/Android context reading') 'core|windows|native'
Assert-Selection 'apps/desktop/features/presentation.ts' @('desktop/readable search','android/Android search','android/Android bookshelf','desktop/answer covers') 'core|windows|native'
Assert-Selection 'apps/desktop/features/reader/sourceView.ts' @('desktop/Markdown','android/Android picture','android/Android context reading') 'core|windows|native'
Assert-Selection 'apps/desktop/features/reader/bookMedia.ts' @('desktop/Markdown','android/Android picture','android/Android context reading') 'core|windows|native'
foreach($name in 'noteContext.ts','NotePanel.tsx','ReadingTable.tsx','FootnoteList.tsx','Footnotes.tsx','Callout.tsx'){
    Assert-Selection "apps/desktop/features/reader/$name" @('desktop/Markdown','android/Android horizontal content','android/Android context reading','desktop/answer covers') 'core|windows|native'
}
foreach($name in 'Formula.tsx','formulas.ts'){
    Assert-Selection "apps/desktop/features/reader/$name" @('desktop/Markdown','android/Android horizontal content','android/Android picture','desktop/answer covers') 'core|windows|native'
}
Assert-Selection 'apps/desktop/features/notes/archiveBrowser.ts' @('desktop/archive manager','android/Android archive manager','android/Android confirms a chapter removal') 'core|windows|native'
Assert-Selection 'apps/desktop/features/study/CardNotes.tsx' @('desktop/drafts survive navigation','android/Android note editor') 'core|windows|native'
Assert-Selection 'apps/desktop/features/settings/SettingsPanel.tsx' 'desktop/@Settings' 'android|mixed|windows|native'
Assert-Selection 'apps/desktop/Review.test.tsx' @('types-desktop','desktop/@Review') 'android|desktop/\*'
Assert-Selection 'apps/desktop/features/settings/ClosePrompt.tsx' @('windows/winflow settings','desktop/@Settings') 'android'
Assert-Selection 'apps/desktop/features/backup/transfer.ts' @('core','native','android/Android data controls') 'visual'
Assert-Selection 'apps/desktop/reader.ts' @('android/*','desktop/*') 'mixed|windows'
Assert-Selection 'apps/desktop/features/reader/rounds.ts' @('desktop/@ReadingRound','android/Android snooze','mixed') 'windows|100k'
foreach($name in 'pdfFlow.ts','PdfTools.tsx','original.ts','PagePicker.tsx'){
    Assert-Selection "apps/desktop/features/reader/$name" @('desktop/@PdfFlow','desktop/PDF chapter','desktop/context reading renders','desktop/offline pages work','android/Android PDF') 'backup|windows|100k'
}
Assert-Selection 'apps/desktop/features/backup/dav.ts' @('core','native','desktop/WebDAV','android/Android data controls') 'visual|mixed'
Assert-Selection 'crates/feedlearn-core/migrations/0020.sql' @('core','windows/winflow','android/*','desktop/*') '^native$'
Assert-Selection 'fixtures/case.md' @('core','desktop/*','android/*') 'visual'
Assert-Selection @('apps/android/Gestures.ts','apps/desktop/features/settings/SettingsPanel.tsx') @('types-android','types-desktop') 'visual|mixed'
Assert-Selection 'scripts/cleanup.ps1' @('cleanup','workflow') 'windows|android|core'
Assert-Selection 'scripts/artifacts.ps1' @('cleanup','workflow') 'windows|android|core'
Assert-Selection 'scripts/perf.ps1' @('mixed','workflow') 'windows|100k'
Assert-Selection 'apps/desktop/features/reader/resources.ts' @('mixed','types-desktop','types-android') 'visual|100k'
Assert-Selection 'apps/desktop/features/reader/ZoomTarget.tsx' @('desktop/image','android/Android picture') 'visual|100k'
Assert-Selection 'apps/desktop/features/notes/directories.ts' @('desktop/management list','android/Android management','desktop/image') 'visual|100k'
Assert-Selection 'apps/desktop/bench/LocalSources.tsx' @('desktop/management list','desktop/image') 'android|visual|100k'
Assert-Selection 'apps/android/tsconfig.json' @('types-android','android/*') 'desktop|core'
Assert-Selection 'apps/desktop/tsconfig.json' @('types-desktop','desktop/*') 'android|core'
Assert-Selection 'apps/desktop/features/study/Tags.tsx' @('desktop/creates and toggles a colored tag','android/Android narrow screen tags') 'windows|100k'
Assert-Selection 'apps/desktop/features/reader/AnnotatedText.tsx' @('desktop/right click on the highlighted','android/Android data controls') 'windows|100k'
Assert-Selection 'new-root.config' @('core','android/*','desktop/*') 'visual'
$startup=@(Get-Checks @('android','startup') $cases @())
Assert-Workflow ($startup.Count -eq 3 -and $startup -contains 'android/*') 'Android startup included by full UI'
$both=@(Get-Checks @('desktop','reader','native','android') $cases @())
Assert-Workflow ($both.Count -eq 6 -and $both -contains 'native-lint' -and $both -notcontains 'native') 'duplicate jobs'
$invalid=$false
try {$null=Get-Checks 'android:window' $cases @()} catch {$invalid=$true}
Assert-Workflow $invalid 'invalid platform must not silently select quick'
$more=@(Get-Checks 'window' $cases @() -Stress -Visual settings)
Assert-Workflow ($more -contains 'windows/winflow settings' -and $more -contains '50k' -and $more -contains '100k' -and $more -contains 'visual/settings') 'optional checks'
$diff=@(Get-ChangedInputs ([ordered]@{new='1';same='2';edit='3'}) ([ordered]@{old='1';same='2';edit='4'}))
Assert-Workflow ($diff.Count -eq 3 -and $diff -notcontains 'same') 'rename, deletion and edit'
$small=[ordered]@{'apps/android/Gestures.ts'='old';'apps/desktop/reader.ts'='a';'Cargo.lock'='locked'}
$win=Get-PlatformDigest $small desktop
$phone=Get-PlatformDigest $small android
$small['apps/android/Gestures.ts']='new'
Assert-Workflow ((Get-PlatformDigest $small desktop) -eq $win -and (Get-PlatformDigest $small android) -ne $phone) 'mobile-only invalidation'
$small['apps/desktop/reader.ts']='b'
Assert-Workflow ((Get-PlatformDigest $small desktop) -ne $win) 'shared invalidation'
$phone=Get-PlatformDigest $small android
$small['Cargo.lock']='changed'
Assert-Workflow ((Get-PlatformDigest $small android) -ne $phone) 'lock invalidation'
$folder=(New-Item -ItemType Directory -Path ".tools/validation-test-$([guid]::NewGuid().ToString('N'))").FullName
if (!(Test-ArtifactPath $folder)) {throw 'Unsafe synthetic folder'}
$log="$folder/synthetic.log";$state="$folder/receipt.json"
$stage=Join-Path $folder "preview-$([guid]::NewGuid().ToString('N'))"
$ready=Join-Path $folder 'ready'
try {
    $null=New-Item -ItemType Directory -Path $stage
    Set-Content -LiteralPath "$stage/test.zip" -Value 'synthetic'
    $failed=$false
    try {Complete-PreviewBundle $stage $ready @('test.zip','test.apk')} catch {$failed=$true}
    Assert-Workflow ($failed -and !(Test-Path $ready)) 'incomplete preview stays private'
    Set-Content -LiteralPath "$stage/test.apk" -Value 'synthetic'
    $failed=$false
    try {Complete-PreviewBundle $stage $ready @('test.zip')} catch {$failed=$true}
    Assert-Workflow ($failed -and !(Test-Path $ready)) 'extra files rejected'
    Complete-PreviewBundle $stage $ready @('test.zip','test.apk')
    $sums=@(Get-Content -LiteralPath "$ready/SHA256.txt")
    Assert-Workflow (!(Test-Path $stage) -and $sums.Count -eq 2 -and
        $sums[0] -ceq ((Get-FileHash "$ready/test.zip").Hash.ToLowerInvariant()+'  test.zip')) 'complete preview moved with checksum'
    Set-Content -LiteralPath $log -Value '1 test: 1 passed, 0 failed'
    $item=@{status='passed';key='a';count=1;stamp='abc';log=(Get-FileHash $log).Hash}
    Write-VerificationRecord $state $item
    Assert-Workflow (Test-CheckReceipt (Read-VerificationRecord $state) a abc $log) 'receipt readback'
    Assert-Workflow (!(Test-CheckReceipt $item a xyz $log)) 'different environment'
    $item.key='visual/backup'
    $item.images='missing'
    Assert-Workflow (!(Test-CheckReceipt $item 'visual/backup' abc $log)) 'missing screenshots'
    $item.key='a'
    $item.status='running'
    Assert-Workflow (!(Test-CheckReceipt $item a abc $log)) 'partial job'
    $item.status='passed'
    foreach($line in '0 tests: 0 passed, 0 failed','2 tests: 1 passed, 0 failed','1 test: 0 passed, 1 failed') {
        Set-Content -LiteralPath $log -Value $line
        $failed=$false
        try {$null=Confirm-TestResults $log nsh} catch {$failed=$true}
        Assert-Workflow $failed "reject $line"
    }
    Assert-Workflow (!(Test-CheckReceipt $item a abc $log)) 'changed log'
    Add-Content -LiteralPath $log -Value '1 test: 1 passed, 0 failed'
    $failed=$false
    try {$null=Confirm-TestResults $log nsh} catch {$failed=$true}
    Assert-Workflow $failed 'mixed success and failure'
    $names=@('cross_platform::desktop_to_mobile_and_back_with_active_wal','cross_platform::cancel_and_unsafe_updates_cannot_commit','other::case')
    $names|ForEach-Object {"✓ Apps\desktop\ext\feedlearn-native\src\lib.rs › $_"}|Set-Content -LiteralPath $log
    $native=Get-DesktopNativeDigest $log
    $names|ForEach-Object {"$($_): test"}|Set-Content -LiteralPath $log
    Assert-Workflow ((Get-ReusableNativeCount $native $log) -eq 3) 'same native cases'
    Add-Content -LiteralPath $log -Value 'extra: test'
    Assert-Workflow ((Get-ReusableNativeCount $native $log) -eq 0) 'changed native cases'
} finally {
    foreach($temp in $stage,$ready) {
        if ((Test-Path $temp) -and (Test-ArtifactPath $temp)) {
            foreach($file in 'test.zip','test.apk','SHA256.txt') {
                $path=Join-Path $temp $file
                if ((Test-Path -LiteralPath $path) -and (Test-ArtifactPath $path)) {[IO.File]::Delete($path)}
            }
            [IO.Directory]::Delete($temp)
        }
    }
    foreach($file in $log,$state) {
        if ((Test-Path -LiteralPath $file) -and (Test-ArtifactPath $file)) {[IO.File]::Delete($file)}
    }
    if (Test-ArtifactPath $folder) {[IO.Directory]::Delete($folder)}
}
$preview=(& "$PSScriptRoot/build.ps1" preview -Plan 6>&1|Out-String)
Assert-Workflow ($preview -match 'StandardOnly' -and $preview -match 'QA APK' -and $preview -match 'AndroidSmoke' -and $preview -notmatch 'Signing Release|installer \+|Bridge|desktop compact') 'default preview'
$pc=(& "$PSScriptRoot/build.ps1" preview -Platform windows -Compact -Installer -Plan 6>&1|Out-String)
Assert-Workflow ($pc -match 'desktop compact' -and $pc -match 'installer \+' -and $pc -notmatch 'QA APK|StandardOnly|AndroidSmoke') 'Windows custom'
$qa=(& "$PSScriptRoot/build.ps1" preview -Platform android -Plan 6>&1|Out-String)
Assert-Workflow ($qa -match 'QA APK' -and $qa -notmatch 'Windows portable') 'mobile preview'
$release=(& "$PSScriptRoot/build.ps1" release -Plan 6>&1|Out-String)
Assert-Workflow ($release -match '76 screenshots' -and $release -match '100k' -and $release -notmatch 'Bridge|QA device') 'release safety'
$bridge=(& "$PSScriptRoot/build.ps1" release -Bridge -Device -Plan 6>&1|Out-String)
Assert-Workflow ($bridge -match 'Android Bridge' -and $bridge -match 'QA device') 'optional release checks'
Write-Host "PASS workflow ($script:tested checks, $($cases.Count) UI cases indexed)"
