# PowerShell 7. Use a new synthetic library for every run. No polling or
# writing into temp directories belonging to other NSH test processes.
param(
    [ValidateSet('mixed','long','visual','50k','100k')][string] $Dataset = 'mixed',
    [switch] $Visual,
    [ValidateSet('reader','settings','backup','about','storage','images')][string]$Page,
    [switch] $Windows,
    [switch] $Phone,
    [switch] $Update,
    [switch] $Folder,
    [ValidateRange(1,3600)][int] $TimeoutSeconds = 600
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local.ps1"
if ($Page) { $Visual=$true }
if ($Visual -or $Folder) { $Dataset = 'visual' }
if ($Windows -and $Dataset -notin 'mixed','long') { throw 'Use -Windows only for mixed or long.' }
if ($Update -and $Dataset -ne 'mixed') { throw 'Use -Update only with the mixed dataset.' }
if (@($Visual,$Windows,$Update,$Folder | Where-Object { $_ }).Count -gt 1) { throw 'Choose one benchmark scenario.' }
$scenario = if ($Folder) { 'Folder' } elseif ($Dataset -eq 'visual') { 'Visual' } elseif ($Windows) { 'Windows' } elseif ($Update) { 'Update' } else { 'Walk' }
if ($Phone -and $scenario -ne 'Walk') {throw 'Use -Phone with a reader walk only.'}
. "$PSScriptRoot/artifacts.ps1"
$stage = New-TestRunDirectory bench
$run = ".tools/runs/$($stage.Name)"
$dir = $stage.FullName
$source = 'apps/desktop'
$ext = 'ext/feedlearn-native'
$null = New-Item -ItemType Directory -Path "$dir/$ext","$dir/data","$dir/shots","$dir/bench"
Write-Host "BENCH $scenario/$Dataset $run"
$data = "$dir/data/feedlearn.db"
cargo run --quiet --locked --release -p feedlearn-core --example seed_benchmark -- $data $Dataset *> "$dir/seed.log"
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $data)) {
    Get-Content "$dir/seed.log" -Tail 6
    throw "Seed failed: $run/seed.log"
}

if ($Folder) {
    # Replace only the newly seeded, conflicting note with an ordinary same-heading edit.
    $sample = Join-Path $dir 'data/feedlearn.scan/待核对.md'
    if ((Get-Content -LiteralPath $sample -Raw) -ne "# 新章节`n不同的内容") { throw 'Unexpected folder fixture' }
    "# 旧章节`n旧内容，补充说明" | Set-Content -LiteralPath $sample -Encoding utf8NoBOM -NoNewline
}
# Only the test entry point supplies an isolated database path.
Copy-Item "$source/icon.svg","$source/nsh.json","$source/nsh.lock","$source/App.tsx","$source/FolderPanel.tsx","$source/FeedPanel.tsx","$source/NotesPanel.tsx","$source/Ui.tsx","$source/Art.tsx","$source/tsconfig.json" $dir
Copy-Item "$source/$ext/Cargo.toml","$source/$ext/Cargo.lock","$source/$ext/src" "$dir/$ext" -Recurse
# The disposable workspace is one level deeper than apps/desktop.
$manifest = Join-Path $dir "$ext/Cargo.toml"
(Get-Content -LiteralPath $manifest -Raw).Replace('../../../../crates/','../../../../../crates/') |
    Set-Content -LiteralPath $manifest -NoNewline -Encoding utf8NoBOM
if (Test-Path "$source/.nsh/rust/Cargo.lock") {
    $null = New-Item -ItemType Directory -Path "$dir/.nsh/rust"
    Copy-Item "$source/.nsh/rust/Cargo.lock" "$dir/.nsh/rust/"
}
Copy-Item "$source/features" "$dir/features" -Recurse
Copy-Item "$source/reader.ts" "$dir/implementation.ts"
# Keep the shared contract inside this run's isolated directory.
Copy-Item "apps/shared" "$dir/shared" -Recurse
foreach ($entry in @('Art.tsx','implementation.ts','features/native.ts','features/reader/shelf.ts','features/reader/position.ts')) {
    $file = Join-Path $dir $entry
    (Get-Content -Raw -LiteralPath $file).Replace('../shared/','./shared/') |
        Set-Content -LiteralPath $file -NoNewline -Encoding utf8NoBOM
}
if ($Page) { Copy-Item "$PSScriptRoot/validation/Page.test.tsx" "$dir/bench/Visual.test.tsx" }
else { Copy-Item "$PSScriptRoot/bench/$scenario.test.tsx" "$dir/bench/" }
if ($scenario -eq 'Folder') { Copy-Item "$PSScriptRoot/bench/Folder.tsx" "$dir/bench/" }
if ($scenario -eq 'Walk') { Copy-Item "$PSScriptRoot/bench/Walk.tsx" "$dir/bench/" }
$location = ConvertTo-Json -InputObject "$dir/data" -Compress
$documents = switch ($Dataset) { '50k' {10} '100k' {20} default {2} }
"export const page:string = '$Page';`nexport const documents = $documents;`nexport const shots = '$run/shots/';`nexport const dataDir = $location;" | Set-Content "$dir/fixture.ts" -Encoding utf8
# The real Windows picker cannot supply a synthetic file. Inject only its decoded input.
$fixtureImport = ''
$picker = if ($scenario -eq 'Visual') {
    $null = New-Item -ItemType Directory -Path "$dir/data/notes/甲","$dir/data/notes/乙"
    # Only the disposable visual fixture gets synthetic cache and trash entries.
    $null = New-Item -ItemType Directory -Path "$dir/data/cache","$dir/data/trash" -Force
    # Build an offline 16:9 image fixture without shipping a screenshot of an old UI.
    Add-Type -AssemblyName System.Drawing
    $sampleImage = "$dir/data/cache/$('a'*64)"
    $bitmap = [Drawing.Bitmap]::new(640,360)
    try {
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.Clear([Drawing.Color]::WhiteSmoke)
            $graphics.FillRectangle([Drawing.Brushes]::Teal,32,32,576,100)
            $graphics.FillRectangle([Drawing.Brushes]::SlateGray,32,156,368,172)
            $graphics.FillRectangle([Drawing.Brushes]::Goldenrod,424,156,184,172)
        } finally { $graphics.Dispose() }
        $bitmap.Save($sampleImage,[Drawing.Imaging.ImageFormat]::Png)
    } finally { $bitmap.Dispose() }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    foreach ($stamp in $now,($now-60000)) {
        'fixture' | Set-Content "$dir/data/trash/feedlearn-$stamp.zip"
    }
    "# 第一份`n示例一" | Set-Content "$dir/data/notes/甲/同名.md" -Encoding utf8
    "# 第二份`n示例二" | Set-Content "$dir/data/notes/乙/同名.md" -Encoding utf8
    "skip" | Set-Content "$dir/data/notes/other.pdf" -Encoding utf8
    $null = New-Item -ItemType Directory -Path "$dir/data/outside"
    "不可导入" | Set-Content "$dir/data/outside/不应导入.md" -Encoding utf8
    $null = New-Item -ItemType Junction -Path "$dir/data/notes/link" -Target "$dir/data/outside"
    $null = New-Item -ItemType Directory -Path "$dir/data/illustrated/handbook" -Force
    Copy-Item -LiteralPath $sampleImage -Destination "$dir/data/illustrated/handbook/reader.png"
    @'
# Field guide
## Illustrated notes
Local screenshot

<a href="https://example.org/manual"><img src="reader.png" alt="FeedLearn" style="width:300px"></a>

![Online](https://example.org/photo.png)
### Captions
Write a useful caption.

<p align="center"><strong>HTML</strong> &amp; Markdown</p>

<kbd>Ctrl</kbd> + <kbd>S</kbd> &nbsp; <u>Underline</u> · <span style="color:#48ab90">Color</span> · <mark>Highlight</mark>

H~2~O and x^2^ · ==Review== · H<sub>2</sub>O and x<sup>2</sup>

<table><tr><th>Topic</th><th>Status</th></tr><tr><td>Notes</td><td>Ready</td></tr></table>
## Notes
Keep a list.
## Reading flow
~~~~mermaid
flowchart LR
  A[Collect] --> B[Read] --> C[Review]
~~~~

> [!NOTE]
> Offline math $E=mc^2$

<details open><summary>Example</summary>

$$
\frac{1}{2} + \sqrt{x}
$$

</details>
'@ | Set-Content "$dir/data/illustrated/handbook/gallery.md" -Encoding utf8
    Copy-Item "$source/pdfFixture.ts" $dir
    $fixtureImport = 'import { samplePdf } from "./pdfFixture";'
    @"
  let first = true;
  reader.pick = async () => {
    if (first) {
      first = false;
      return reader.previewNote("归档示例.md", "# 更新的收藏\n新版本已替换旧正文。\n# 新草稿\n现在的草稿正文。");
    }
    reader.overlay.set("pdf");
    const data = samplePdf([
      "0.09 0.30 0.26 rg BT /F 29 Tf 48 732 Td (Active recall) Tj ET " +
      "0.09 0.30 0.26 RG 48 716 m 552 716 l S 0.15 0.18 0.20 rg " +
      "BT /F 15 Tf 48 682 Td (Close the book and explain the main idea.) Tj ET " +
      "0.94 0.96 0.95 rg 48 532 504 116 re f 0.06 0.40 0.33 rg 48 532 4 116 re f " +
      "BT /F 18 Tf 68 611 Td (1. Write from memory) Tj ET " +
      "0.15 0.18 0.20 rg BT /F 14 Tf 68 580 Td (List three points. Mark the gaps in your explanation.) Tj ET " +
      "BT /F 18 Tf 48 488 Td (2. Check your notes) Tj ET " +
      "BT /F 14 Tf 48 458 Td (Compare your answer with the original page.) Tj ET " +
      "BT /F 20 Tf 48 402 Td (3. Practice) Tj ET BT /F 14 Tf 48 370 Td 19 TL (''') Tj T* (Begin on this page) Tj T* T* (Leave space between examples) Tj ET",
      "BT /F 14 Tf 48 730 Td 24 TL (and continue on the next.) Tj T* (''') Tj T* /F 22 Tf (4. Next section) Tj T* /F 14 Tf (Spaced repetition) Tj ET " +
      "BT /F 14 Tf 76 610 Td (Plan a short review.) Tj ET BT /F 14 Tf 48 576 Td (1. Read the summary) Tj 0 -22 Td (- Revisit key ideas) Tj ET " +
      "BT /F 14 Tf 48 502 Td (Topic) Tj 120 0 Td (Review) Tj -120 -24 Td (Notes) Tj 120 0 Td (Tomorrow) Tj ET " +
      "BT /M 12 Tf 48 440 Td (''') Tj 28.8 -18 Td (First line) Tj /F 12 Tf -28.8 -18 Td (Wrapped line) Tj 86.4 -18 Td (Nested line) Tj /M 12 Tf -86.4 -18 Td (''') Tj 0 -36 Td (## Comment) Tj ET BT /F 8 Tf 290 30 Td (2) Tj ET",
    ], ["3. Practice", "4. Next section"], "Study methods");
    reader.original.remember("学习方法讲义.pdf", new File([data], "学习方法讲义.pdf"));
    reader.pdf.start("学习方法讲义.pdf", data);
  };
"@
} else { '' }
@"
$fixtureImport
import { createReader as create } from './implementation';
export type { Mode, Review, ReviewItem, Card } from './implementation';
export const createReader = () => {
  const reader = create($location$(if($Phone){', {scope:"bench",selected:()=>{},restored:async()=>{}}'}));
  $picker
  return reader;
};
"@ | Set-Content "$dir/reader.ts" -Encoding utf8

$stdout = "$dir/out.log"
$stderr = "$dir/err.log"
$arguments = @('test',"$run/bench/$scenario.test.tsx")
if ($scenario -in 'Visual','Windows') { $arguments += @('--target','windows','--release','-v') }
if ($scenario -eq 'Update') { $arguments += '--release' }
$worker = 'nsh-app-feedlearn-native-test'
$old = @(Get-Process -Name $worker -ErrorAction SilentlyContinue | ForEach-Object Id)
$proc = Start-Process -FilePath (Get-Command nsh).Source -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
$watch = [Diagnostics.Stopwatch]::StartNew()
$memory = @{}
try {
    while (!$proc.WaitForExit(80)) {
        if ($watch.Elapsed.TotalSeconds -gt $TimeoutSeconds) {
            throw "Timed out after $TimeoutSeconds s. See $run"
        }
        if ($scenario -eq 'Walk') {
            $hosts = @(Get-Process -Name $worker -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $old })
            if ($hosts.Count -ne 1) { continue }
            $record = Select-String -LiteralPath $stdout,$stderr -Pattern 'WALK .*"count":"?(\d+|search)' | Select-Object -Last 1
            if ($record) {
                $key = $record.Matches[0].Groups[1].Value
                if (!$memory.ContainsKey($key)) {
                    $memory[$key] = [math]::Round($hosts[0].WorkingSet64 / 1MB,2)
                }
            }
        }
    }
} finally {
    if (!$proc.HasExited) { $proc.Kill($true) }
}
$log = @(Get-Content -LiteralPath $stdout,$stderr -Encoding utf8)
$marker = @{Folder='folder 1';Walk='walk 6000';Visual='visual 76';Windows='windows 500';Update='update 10000'}[$scenario]
if ($Page) { $marker="page $Page" }
if ($proc.ExitCode -ne 0 -or !($log -match '1 test: 1 passed, 0 failed') -or
    !($log -match "BENCH_OK $marker") -or ($log -match 'VISUAL skip|"step":"skip"')) {
    $log | Select-Object -Last 10
    throw "Incomplete $scenario run (exit $($proc.ExitCode)). See $run"
}
if ($Page) {
    Add-Type -AssemblyName System.Drawing
    foreach($theme in 'light','dark') {
        $bitmap=[Drawing.Bitmap]::new("$dir/shots/windows-$Page-$theme.png")
        try {
            if ($bitmap.Width -ne 890 -or $bitmap.Height -ne 660) { throw 'Page viewport changed' }
            $dark=0;$light=0
            for($x=5;$x -lt 890;$x+=9) {for($y=5;$y -lt 660;$y+=9) {
                $value=$bitmap.GetPixel($x,$y).GetBrightness()
                if ($value -lt 0.35) {$dark++}
                if ($value -gt 0.65) {$light++}
            }}
            if ($dark -lt 8 -or $light -lt 8 -or (($theme -eq 'dark') -ne ($dark -gt $light))) { throw "Wrong theme or blank view: $Page $theme" }
        } finally {$bitmap.Dispose()}
    }
} elseif ($scenario -eq 'Visual') {
    . "$PSScriptRoot/results.ps1"
    Confirm-VisualScreenshots $dir
} elseif ($scenario -eq 'Walk') {
    $rows = @(foreach ($line in $log) {
        if ($line -match 'WALK (\{.*\})') {
            $row = $Matches[1] | ConvertFrom-Json
            $row | Add-Member -NotePropertyName hostWorkingSetMiB -NotePropertyValue $memory[[string]$row.count]
            $row
        }
    })
    $expected = ((0..12 | ForEach-Object { $_ * 500 }) -join ',') + ',search'
    if (($rows | ForEach-Object { $_.count }) -join ',' -ne $expected) {
        throw "Missing benchmark checkpoints. See $run"
    }
    $rows | ConvertTo-Json | Set-Content "$dir/metrics.json" -Encoding utf8
    $history = if ($Phone) {".tools/perf-phone-$Dataset.jsonl"} else {".tools/perf-$Dataset.jsonl"}
    $sample = [ordered]@{ time=(Get-Date -Format o); startup=[double]$rows[0].startupMs; turn=[double]$rows[-2].avgMs; search=[double]$rows[-1].searchMs }
    $actions=@(foreach($line in $log){if($line -match 'ACTIONS (\{.*\})'){ $Matches[1] | ConvertFrom-Json }})
    if ($actions.Count -ne 1) { throw "Missing reader action timings. See $run" }
    $budget=if($Phone){@{sourcesMs=200;sectionMs=150;flagMs=100;search=300;turnP95=100}}else{@{sourcesMs=100;sectionMs=100;flagMs=50;search=150;turnP95=50}}
    foreach($k in 'sourcesMs','sectionMs','flagMs'){
        if ($null -eq $actions[0].$k -or $actions[0].$k -lt 0) {throw "Missing $k"}
        $sample[$k]=[double]$actions[0].$k
    }
    $sample.turnP95=($rows[1..12].p95Ms | Measure-Object -Maximum).Maximum
    foreach($k in $budget.Keys){if($sample[$k] -gt $budget[$k]){Write-Warning "$k exceeded target $($budget[$k]) ms"}}
    Write-Host ('Reader logic (phone={0}) sources {1:N2}, section {2:N2}, flag {3:N2}, worst batch turn P95 {4:N2} ms' -f $Phone,$sample.sourcesMs,$sample.sectionMs,$sample.flagMs,$sample.turnP95)
    if ($documents -gt 2) {
        $rounds=@(foreach($line in $log){if($line -match 'ROUND (\{.*\})'){ $Matches[1] | ConvertFrom-Json }})
        if ($rounds.Count -ne 1 -or $rounds[0].count -ne ($documents*5000+6) -or
            $rounds[0].steps -ne 500 -or $rounds[0].shuffleMs -le 0) {
            throw "Missing or incomplete random round. See $run"
        }
        $sample.shuffle=[double]$rounds[0].shuffleMs
        Write-Host ('Reader shuffle {0:N2} ms, {1} cards, {2} moves' -f $sample.shuffle,$rounds[0].count,$rounds[0].steps)
    }
    $recent = if (Test-Path $history) { Get-Content $history -Tail 5 | ForEach-Object { $_ | ConvertFrom-Json } }
    foreach ($metric in 'startup','turn','search') {
        if ($sample[$metric] -le 0) { throw "Missing performance metric: $metric" }
        if (@($recent).Count -ge 3) {
            $base = @($recent.$metric | Sort-Object)[[Math]::Floor(@($recent).Count/2)]
            if ($sample[$metric] -gt 1.5*$base) { Write-Warning "$metric exceeded 150% of recent median ($base ms)" }
        }
    }
    $sample | ConvertTo-Json -Compress | Add-Content -LiteralPath $history
    Write-Host ('Reader start {0:N2} ms, first/last 500 avg {1:N3}/{2:N3} ms, search {3:N2} ms, RSS samples {4}/14' -f $rows[0].startupMs,$rows[1].avgMs,$rows[-2].avgMs,$rows[-1].searchMs,$memory.Count)
} elseif ($scenario -eq 'Update') {
    $log | Where-Object { $_ -match 'UPDATE \{' } | Select-Object -Last 1 | ForEach-Object { Write-Host $_.Trim() }
}
if ($scenario -eq 'Visual') {
    # Unlink just the junction created above, never recurse into the target.
    $link = Get-Item -LiteralPath "$dir/data/notes/link"
    if ((Test-ArtifactPath $link.Parent.FullName) -and $link.LinkType -eq 'Junction' -and
        $link.LinkTarget -eq [IO.Path]::GetFullPath("$dir/data/outside")) {
        [IO.Directory]::Delete($link.FullName)
    }
}
$group=if ($Page) {"Visual-$Page"}else{"$scenario-$Dataset"}
Complete-ArtifactRun $dir $group
& "$PSScriptRoot/cleanup.ps1" quick
Write-Host "PASS $marker $run"
exit 0
