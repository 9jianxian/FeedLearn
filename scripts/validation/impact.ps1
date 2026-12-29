# Each substring is checked against the actual test inventory. NSH --filter
# uses a literal substring, not a regex. Keep the individual selections small.
$moduleTests=[ordered]@{
    startup=@{android=@('Android narrow screen, library')}
    gestures=@{android=@('Android reading edges','Android horizontal content','Android swipe from body','Android card gestures','Android dock follows','Android library swipes','returning to an unfinished')}
    window=@{windows=@('winflow settings')}
    reader=@{desktop=@('full text retains','checkpoint drains','shared passage survives','context reading renders','context reading jumps','short excerpts keep','winflow reader can browse','winflow reader navigation');android=@('Android immersive','Android reading preference','Android reading edges','Android context reading','shared flags, saved position')}
    round=@{desktop=@('@ReadingRound');android=@('Android restores the stored','Android remembers shuffle','temporary reading','Android snooze','Android reading preference')}
    pdf=@{desktop=@('@PdfFlow','PDF chapter','PDF preview','PDF link preferences','PDF section continues','illustrated PDF','offline pages work','nested PDF bookmarks','context reading renders');android=@('Android PDF')}
    search=@{desktop=@('search jumps','full text search','search close','readable search');android=@('Android search')}
    settings=@{desktop=@('@Settings','settings fit minimum');android=@('Android settings','Android edits cache','Android data controls')}
    backup=@{desktop=@('backup','transfer rejects','auto sync coalesces','WebDAV');android=@('Android settings keep','Android data controls')}
    review=@{desktop=@('@Review','answer covers','winflow reader review','drafts survive navigation');android=@('Android review','ordinary review','rating undo','Android answer covers','Android note editor')}
    import=@{desktop=@('import','folder automatic updates');android=@('Android quick import','Android import','Android rejects malformed','Android preview blocks')}
    images=@{desktop=@('image','PDF crops');android=@('Android picture','Android data controls')}
    markdown=@{desktop=@('Markdown','HTML','long code','right click on the highlighted');android=@('Android horizontal content','Android swipe from body','Android data controls')}
    notes=@{desktop=@('outline','archive manager','nested shelves','management list');android=@('Android archive manager','Android confirms a chapter removal','Android management','Android bookshelf','Android opens all library','Android library swipes')}
    labels=@{desktop=@('creates and toggles a colored tag','management list');android=@('Android narrow screen tags','Android opens all library')}
    sync=@{core=$true;native=$true;desktop=@('WebDAV','auto sync coalesces','backup policy','conflicts stay pending');android=@('Android settings keep','Android data controls')}
    storage=@{core=$true;native=$true;desktop=@('transfer rejects','backup','storage','archive manager');android=@('Android settings keep','Android edits cache','Android data controls','Android PDF reopens')}
    core=@{core=$true}
    native=@{native=$true}
    desktop=@{desktop=@('*')}
    android=@{android=@('*')}
    shared=@{desktop=@('*');android=@('*')}
    safety=@{core=$true;native=$true;desktop=@('*');android=@('*');windows=@('winflow')}
    workflow=@{workflow=$true}
    cleanup=@{cleanup=$true}
    docs=@{}
}
function Get-AndroidSources($Inputs) {
    # Resolve relative TS imports, including re-exports, independent of which
    # directory happens to own the implementation.
    $visited=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $todo=[Collections.Generic.Stack[string]]::new()
    $todo.Push('apps/android/App.tsx')
    while ($todo.Count) {
        $path=$todo.Pop()
        if (!$visited.Add($path) -or !$Inputs.Contains($path)) {continue}
        $folder=Split-Path -Parent $path
        $source=Get-Content -LiteralPath $path -Raw
        foreach($m in [regex]::Matches($source,'(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["''](\.[^"'']+)["'']')) {
            $stem=[IO.Path]::GetRelativePath($artifactRoot,[IO.Path]::GetFullPath((Join-Path $folder $m.Groups[1].Value),$artifactRoot)).Replace('\','/')
            foreach($suffix in '.ts','.tsx','/index.ts','/index.tsx','') {
                if ($Inputs.Contains($stem+$suffix)) {$todo.Push($stem+$suffix);break}
            }
        }
    }
    return ,$visited
}
function Get-Impact([string]$Path,$Android,$Inputs) {
    $p=$Path.Replace('\','/') -replace '^\./',''
    if ($p -match '^fixtures/|(^|/)(Cargo\.(lock|toml)|nsh\.(lock|json))$|^\.cargo/|^rust-toolchain') {return 'safety'}
    if ($p -match '^(docs/|[^/]+\.md$)|\.md$|^\.git(ignore|attributes)$') {return 'docs'}
    if ($p -in 'LICENSE','THIRD-PARTY-NOTICES.txt') {return 'docs','workflow'}
    if ($p -match '^scripts/(test-cleanup|cleanup|artifacts)\.ps1$') {return 'cleanup','workflow'}
    if ($p -match '^apps/(android|desktop)/tsconfig\.json$') {return $Matches[1]}
    if ($p -match '^scripts/') {return 'workflow'}
    if ($p -match '^crates/|^apps/desktop/ext/') {
        $native=$p.StartsWith('apps/')
        if ($p -match 'migrations/|/(schema|migrate|migration|reconcile|transfer|matching|library|lib|profile|interruption)\.rs$') {return 'safety'}
        if ($p -match '/(dav|delta|sync)(/|\.)') {return 'sync'}
        if ($p -match '/(storage|policy|device|maintenance|backup|restore|local_note|cross_platform|archive|folders?)') {return 'storage'}
        if ($native) {'native'} else {'core'}
        switch -Regex ($p) {
            'pdf' {'pdf';return}
            'feeds|parser|markdown|diagrams|html' {'markdown';'import';return}
            'media|picture|image' {'images';return}
            '/(context|parse)\.rs$' {'markdown';'import';'reader';'storage';return}
            '/(learning|study|flag_edit)' {'review';return}
            '/(excerpt|discovery|index)' {'round';'search';return}
            default { 'shared' }
        }
        return
    }
    if ($p -match '^apps/(desktop|android)/([\w/-]+)\.test\.tsx$' -and $Inputs.Contains($p)) {
        return "$($Matches[1]):@$($Matches[2])"
    }
    if ($p -match '^apps/android/Gestures\.ts$') {return 'gestures'}
    if ($p -match '^apps/android/platform/') {return 'android','native'}
    if ($p -match '^apps/android/') {
        switch -Regex ($p) {
            '/Reading\.tsx$' {'android:reader';'gestures';return}
            '/Search\.tsx$' {'android:search';return}
            '/(Library|ManageCards)\.tsx$' {'android:notes';'android:review';return}
            default {'android'}
        }
        return
    }
    if ($p -match '^apps/shared/position\.ts$') {return 'reader','round'}
    if ($p -match '^apps/shared/|^apps/desktop/reader\.ts$') {return 'shared'}
    if ($p -notmatch '^apps/desktop/') {return 'safety'}
    if ($p -match '\.test\.tsx?$') {return 'desktop'}
    if ($p -match '/(device\.ts|ClosePrompt\.tsx)$') {
        'window';'desktop:settings'
        if ($Android.Contains($p) -or !$Inputs.Contains($p)) {'android:settings'}
        return
    }
    $both=$Android.Contains($p) -or !$Inputs.Contains($p)
    $prefix=if($both){''}else{'desktop:'}
    switch -Regex ($p) {
        '/features/presentation\.ts$' {'reader';'review';'notes';'search';return}
        '/reader/(bookMedia\.ts|sourceView\.ts|ZoomTarget\.tsx|BookText\.tsx|MarkdownBody\.tsx)$' {'images';'reader';'markdown';return}
        '/HorizontalBlock\.tsx$' {'gestures';'desktop:markdown';return}
        '/reader/(noteContext|NotePanel|ReadingTable|Callout|Footnotes|FootnoteList)\.tsx?$' {'markdown';'reader';'gestures';'review';return}
        '/reader/Formulas?\.tsx?$' {'markdown';'gestures';'review';'images';return}
        '/readingSwipe\.ts$' {'gestures';'reader';return}
        '/reader/resources\.ts$' {'round';'reader';'images';'pdf';return}
        '/(rounds|queue)\.ts$' {'round';return}
        'pdf|/original\.ts$|/PagePicker' {"$($prefix)pdf";return}
        'Markdown|NoteText|AnnotatedText|codeInk' {"$($prefix)markdown";return}
        '/study/(Tags|Labels|labelTree)\.' {"$($prefix)labels";"$($prefix)notes";"$($prefix)review";return}
        '/(Image|picture|CacheStorage)' {"$($prefix)images";"$($prefix)settings";return}
        '/settings/' {"$($prefix)settings";return}
        '/backup/(transfer|storage)\.ts$' {'storage';return}
        '/backup/dav\.ts$' {'sync';return}
        '/backup/' {"$($prefix)backup";return}
        '/study/' {"$($prefix)review";return}
        '/search/|QuickOpen' {"$($prefix)search";return}
        '/bench/LocalSources\.tsx$' {'desktop:notes';'desktop:images';return}
        '/notes/directories\.ts$' {'notes';'images';return}
        '/notes/|NotesPanel' {"$($prefix)notes";return}
        '/import/|FolderPanel|FeedPanel' {"$($prefix)import";return}
        '/reader/' {"$($prefix)reader";return}
        default {if ($both) {'shared'}else{'desktop'}}
    }
}
function Get-TestCatalog($Inputs) {
    foreach($path in $Inputs.Keys) {
        if ($path -notmatch '^apps/(android|desktop)/.*\.test\.tsx?$') {continue}
        $platform=$Matches[1]
        foreach($match in [regex]::Matches((Get-Content -Raw -LiteralPath $path),'(?m)^\s*test\(\s*["'']([^"''\r\n]+)["'']')) {
            [pscustomobject]@{platform=$platform;path=$path;title=$match.Groups[1].Value}
        }
    }
}
function Get-Checks([string[]]$Modules,$Catalog,[string[]]$Changes,[switch]$Stress,[string]$Visual) {
    $tasks=[ordered]@{}
    $tasks['quick']=$true
    foreach($module in $Modules) {
        $platform,$name=$module -split ':',2
        if (!$name) {$name=$platform;$platform=''}
        if ($platform -in 'desktop','android' -and $name -match '^@[\w/-]+$') {
            $tasks["types-$platform"]=$true
            $tasks["$platform/$name"]=$true
            continue
        }
        if (!$moduleTests.Contains($name)) {throw "Unknown module $name. Choose $($moduleTests.Keys -join ', ')"}
        if ($platform -and ($platform -notin 'desktop','windows','android' -or !$moduleTests[$name].ContainsKey($platform))) {
            throw "No tests for $module"
        }
        foreach($target in $moduleTests[$name].Keys) {
            if ($platform -and $target -ne $platform) {continue}
            if ($target -in 'android','desktop','windows') {
                $app=if($target -eq 'windows'){'desktop'}else{$target}
                $tasks["types-$app"]=$true
                foreach($filter in $moduleTests[$name][$target]) {
                    $tasks["$target/$filter"]=$true
                }
            }else{$tasks[$target]=$true}
        }
    }
    if ($Changes -match '(/(rounds|queue|resources|search|discovery|excerpt|index)\.((t|r)s)$|^scripts/bench/Walk\.|^scripts/perf\.ps1$)') {$tasks['mixed']=$true}
    if ($Changes -match '^scripts/bench/Update\.|/(matching|reconcile)\.rs$') {$tasks['update']=$true}
    if ($Stress) {$tasks['50k']=$true;$tasks['100k']=$true}
    if ($Visual) {$tasks["visual/$Visual"]=$true}
    # A whole app already includes that platform's narrower headless tests.
    # NSH desktop also runs the complete shared native suite on this host.
    if ($tasks.Contains('desktop/*') -and $tasks.Contains('native')) {
        $tasks.Remove('native')
        $tasks['native-lint']=$true
    }
    $list=@('quick','workflow','cleanup','core','native','native-lint','types-desktop','types-android')
    foreach($key in $list) {if ($tasks.Contains($key)) {$key}}
    foreach($target in 'desktop','android','windows') {
        $app=if($target -eq 'windows'){'desktop'}else{$target}
        $tests=@($Catalog|Where-Object platform -eq $app)
        $covered=@{}
        foreach($key in ($tasks.Keys|Where-Object {$_ -like "$target/*"}|Sort-Object @{Expression={$_.Length}},@{Expression={$_}})) {
            $filter=($key -split '/',2)[1]
            if ($filter -eq '*') {$key;break}
            $found=if ($filter.StartsWith('@')) {
                @($tests |Where-Object path -eq "apps/$app/$($filter.Substring(1)).test.tsx")
            }else{
                @($tests |Where-Object {$_.title.Contains($filter)})
            }
            if (!$found) {throw "No matching tests for $key. Update scripts/validation/impact.ps1."}
            if (@($found|Where-Object {!$covered.ContainsKey($_.title)}).Count) {
                $key
                foreach($t in $found){$covered[$t.title]=$true}
            }
        }
    }
    foreach ($key in $tasks.Keys) {if ($key -match '^(50k|100k|mixed|update|visual/)') {$key}}
}
