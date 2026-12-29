#requires -Version 7.0
param([string]$Mode,[string[]]$Modules,[string[]]$Files,[switch]$Force,[switch]$AndroidSmoke,[switch]$Stress,[string]$Visual)
$ErrorActionPreference='Stop'
$inspect=$Mode -in 'plan','inventory'
. "$PSScriptRoot/../artifacts.ps1"
. "$PSScriptRoot/../results.ps1"
. "$PSScriptRoot/inputs.ps1"
. "$PSScriptRoot/impact.ps1"

function Invoke-LocalCheck([string]$Key,[string]$Log) {
    $kind=''
    $required=@()
    $global:LASTEXITCODE=0
    switch -Regex ($Key) {
        '^workflow$' {& ./scripts/test-workflow.ps1 *> $Log;break}
        '^cleanup$' {& ./scripts/test-cleanup.ps1 *> $Log;break}
        '^core$' {
            cargo fmt --all -- --check *> $Log
            if ($LASTEXITCODE) {break}
            cargo clippy --workspace --all-targets --locked -- -D warnings *>> $Log
            if ($LASTEXITCODE) {break}
            cargo test --workspace --locked *>> $Log
            $kind='cargo'
            break
        }
        '^native(-lint)?$' {
            $manifest='apps/desktop/ext/feedlearn-native/Cargo.toml'
            cargo fmt --manifest-path $manifest -- --check *> $Log
            if ($LASTEXITCODE) {break}
            cargo clippy --manifest-path $manifest --all-targets --locked -- -D warnings *>> $Log
            if ($LASTEXITCODE) {break}
            if ($Key -eq 'native-lint') {break}
            cargo test --manifest-path $manifest --locked *>> $Log
            $kind='cargo'
            $required=@('desktop_to_mobile_and_back_with_active_wal','cancel_and_unsafe_updates_cannot_commit')
            break
        }
        '^types-(desktop|android)$' {nsh check "apps/$($Matches[1])" *> $Log;break}
        '^(windows|desktop|android)/(.+)$' {
            $platform=$Matches[1];$selector=$Matches[2]
            $app=if ($platform -eq 'android') {'android'}else{'desktop'}
            $path="apps/$app"
            $options=@()
            if ($selector.StartsWith('@')) {
                $path+='/'+$selector.Substring(1)+'.test.tsx'
                $cases=@($catalog | Where-Object path -eq $path)
            }elseif ($selector -eq '*') {
                $cases=@($catalog | Where-Object platform -eq $app)
            }else{
                $options+=@('--filter',$selector)
                $cases=@($catalog | Where-Object { $_.platform -eq $app -and $_.title.Contains($selector) })
            }
            if (!$cases.Count) {throw "Empty test selection $Key"}
            $required=@($cases.title)
            if ($selector -eq '*' -and $app -eq 'desktop') {
                $required+=@('desktop_to_mobile_and_back_with_active_wal','cancel_and_unsafe_updates_cannot_commit')
            }
            if ($platform -eq 'windows') {$options+=@('--target','windows')}
            nsh test $path @options *> $Log
            $kind='nsh'
            break
        }
        '^(mixed|50k|100k|update|visual/)' {
            if ($Key -like 'visual/*') {& ./scripts/perf.ps1 -Page $Key.Split('/')[1] *> $Log}
            elseif ($Key -eq 'update') {& ./scripts/perf.ps1 -Update *> $Log}
            else {& ./scripts/perf.ps1 -Dataset $Key -TimeoutSeconds 1200 *> $Log}
            break
        }
        default {throw "No command for $Key"}
    }
    if ($LASTEXITCODE) {throw "$Key exit $LASTEXITCODE"}
    if ($kind) { return Confirm-TestResults $Log $kind $required }
    if ($Key -eq 'workflow') {
        $hit=Select-String -LiteralPath $Log -Pattern '^PASS workflow \((\d+) checks,'
        if (!$hit) {throw 'Missing workflow results'}
        return [int]$hit.Matches[0].Groups[1].Value
    }
    if ($Key -ne 'native-lint' -and $Key -notlike 'types-*' -and !(Select-String -LiteralPath $Log -Pattern '^PASS ' -Quiet)) {throw "Missing result for $Key"}
    return 1
}

$cache="$artifactRoot\.tools\validation"
$statePath="$cache\state.json"
$guard=$null
$savedEnv=Get-LocalVariables
try {
    . "$PSScriptRoot/../local.ps1" -InspectOnly:$inspect
    if (!$inspect) {
        if (!(Test-ArtifactPath $tools)) {throw 'Unsafe tools folder'}
        $null=[IO.Directory]::CreateDirectory($cache)
        if (!(Test-ArtifactPath $cache)) {throw 'Unsafe validation cache'}
        $guard=[IO.File]::Open("$cache\run.lock",'OpenOrCreate','ReadWrite','None')
    }
    $snapshot=Get-WorkspaceInputs
    $catalog=@(Get-TestCatalog $snapshot)
    if ($Mode -eq 'inventory') {
        Write-Host "Current UI inventory | desktop $(@($catalog|Where-Object platform -eq desktop).Count), Android $(@($catalog|Where-Object platform -eq android).Count)"
        $version=(Get-Content apps/desktop/nsh.json -Raw|ConvertFrom-Json).version
        if ($version -match '^\d+\.\d+\.\d+(-rc\.\d+)?$') {
            $manifest=Read-VerificationRecord "release/FeedLearn-$version-构建清单.json"
            if ($manifest.tests) {
                $t=$manifest.tests
                Write-Host "Prior $version | Rust $($t.core), desktop $($t.desktop) including native $($t.native), Windows $($t.windows), Android $($t.android) (overlap, historical only)"
            }
        }
        $catalog|Group-Object path|Select-Object Name,Count|Format-Table -AutoSize
        foreach($n in $moduleTests.Keys) {Write-Host "$n  $((Get-Checks $n $catalog @()) -join ' | ')"}
        Get-VerificationHistory $cache
        return
    }
    $environment=Get-VerificationEnvironment
    $previous=Read-VerificationRecord $statePath
    $automatic=!$Files -and !$Modules
    if ($Files) {
        $changes=@($Files | ForEach-Object { $_.Replace('\','/') -replace '^\./','' })
        Write-Host 'SIMULATION (no tests or cache writes)'
    }elseif ($Modules) {$changes=@()}
    elseif ($previous -and $previous.schema -eq 1 -and $previous.inputs -is [Collections.IDictionary]) {
        $changes=@(Get-ChangedInputs $snapshot $previous.inputs)
        if ($previous.environment -cne $environment) {
            Write-Host 'Environment changed. Revalidate both platforms.'
            $Modules=@('safety','workflow')
        }
    }else{
        $changes=@(Get-InitialChanges $snapshot)
    }
    if ($changes.Count) {
        $reachable=Get-AndroidSources $snapshot
        $Modules+=@(foreach($path in $changes) {Get-Impact $path $reachable $snapshot})
        Write-Host "CHANGED $($changes.Count) | $(($changes|Select-Object -First 15) -join ', ')"
    }
    if ($AndroidSmoke) {$Modules+=@('startup')}
    if (!$Modules) {$Modules=@('docs')}
    $Modules=@($Modules|Sort-Object -Unique)
    $checks=@(Get-Checks $Modules $catalog $changes -Stress:$Stress -Visual $Visual)
    if ($automatic -and !$changes.Count -and $Modules.Count -eq 1 -and $Modules[0] -eq 'docs') {
        Write-Host 'SCOPE unchanged'
    }else{Write-Host "SCOPE $($Modules -join ', ')"}
    if (!$inspect) {
        & ./scripts/verify.ps1 quick
        if ($LASTEXITCODE) {throw 'Quick checks failed'}
    }else{Write-Host 'RUN quick'}
    $digests=@{}
    $summary=@()
    foreach($key in $checks) {
        if ($key -eq 'quick') {continue}
        $scope=switch -Regex ($key) {
            '^native-lint$' {'native';break}
            '^(core|native|cleanup|workflow)$' {$key;break}
            '^(types-)?android' {'android';break}
            default {'desktop'}
        }
        if (!$digests.ContainsKey($scope)) {$digests[$scope]=Get-PlatformDigest $snapshot $scope}
        $stamp=Get-InputHash @('v1',$key,$environment,$digests[$scope])
        $stem="$cache\$(Get-InputHash @($key))"
        $record="$stem.json";$log="$stem.log"
        $prior=Read-VerificationRecord $record
        if (!$Files -and !$Force -and (Test-CheckReceipt $prior $key $stamp $log)) {
            Write-Host "REUSE $key ($($prior.count))"
            $summary+=@{key=$key;status='reused';count=$prior.count}
            continue
        }
        Write-Host "RUN $key"
        if ($inspect) {continue}
        if ((Test-Path -LiteralPath $log) -and !(Test-ArtifactPath $log)) {throw 'Unsafe log'}
        $watch=[Diagnostics.Stopwatch]::StartNew()
        Write-VerificationRecord $record @{status='running';key=$key}
        try {
            $count=Invoke-LocalCheck $key $log
            if ($count -le 0) {throw 'No tests'}
            $after=Get-WorkspaceInputs
            if ((Get-PlatformDigest $after $scope) -cne $digests[$scope]) {throw "Inputs changed during $key"}
            $receipt=[ordered]@{key=$key;stamp=$stamp;status='passed';log=(Get-FileHash -LiteralPath $log).Hash
                count=$count;seconds=[Math]::Round($watch.Elapsed.TotalSeconds,2);completed=(Get-Date -Format o)}
            if ($key -like 'visual/*') {
                $receipt.images=Get-PageProof $key $log
                if (!$receipt.images) {throw 'Missing page screenshots'}
            }
            Write-VerificationRecord $record $receipt
            $summary+=$receipt
            Write-Host "PASS $key ($count) $($receipt.seconds)s"
        }catch{
            Write-Host "FAIL $key | $log"
            if (Test-Path -LiteralPath $log) {Get-Content -LiteralPath $log -Tail 12}
            throw
        }
    }
    if ($inspect) {Write-Host 'PLAN ONLY | no builds, signing, uploads or device operations';return}
    if (@(Get-ChangedInputs (Get-WorkspaceInputs) $snapshot).Count -or (Get-VerificationEnvironment) -cne $environment) {
        throw 'Inputs or tools changed. Re-run auto to refresh the baseline.'
    }
    if ($automatic) {Write-VerificationRecord $statePath @{schema=1;inputs=$snapshot;environment=$environment}}
    Write-VerificationRecord "$cache\last.json" @{mode=$Mode;modules=$Modules;changes=$changes;checks=$summary}
    Write-Host "PASS $Mode | quick + $(@($summary|Where-Object status -eq 'passed').Count) executed | $(@($summary|Where-Object status -eq 'reused').Count) reused | no packaging"
} finally {
    if ($guard) {$guard.Dispose()}
    Restore-LocalVariables $savedEnv
}
