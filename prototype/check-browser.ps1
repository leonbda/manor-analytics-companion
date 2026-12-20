param([string]$BrowserPath, [switch]$Live)

$ErrorActionPreference = 'Stop'
if (!$BrowserPath) {
    $BrowserPath = @(
        'C:\Program Files\Google\Chrome\Application\chrome.exe'
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
        'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
    ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (!$BrowserPath -or !(Test-Path -LiteralPath $BrowserPath)) {
    throw 'Set -BrowserPath to the Chrome or Edge executable.'
}

$output = Join-Path (Split-Path -Parent $PSScriptRoot) ('.work\browser-check-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $output | Out-Null
$sourcePath = Join-Path $PSScriptRoot 'index.html'
$source = Get-Content -LiteralPath $sourcePath -Raw -Encoding utf8
$check = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'browser-check.js') -Raw -Encoding utf8
$fixture = Join-Path $output 'fixture.html'
Set-Content -LiteralPath $fixture -Value ($source.Replace('</body>', "<script>$check</script></body>")) -Encoding utf8
$fixtureUri = [uri]::new($fixture).AbsoluteUri
$liveCheck = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'browser-live-check.js') -Raw -Encoding utf8
$liveFixture = Join-Path $output 'live-fixture.html'
$liveSource = $source.Replace('const liveMode = location.protocol === "http:" || location.protocol === "https:";', 'const liveMode = true;').Replace('      poll();', '      // The fixture starts the first poll.')
Set-Content -LiteralPath $liveFixture -Value ($liveSource.Replace('</body>', "<script>$liveCheck</script></body>")) -Encoding utf8
$liveFixtureUri = [uri]::new($liveFixture).AbsoluteUri

function Invoke-Chromium($name, $uri, $action, $size) {
    $profile = Join-Path $output "$name-profile"
    $stdout = Join-Path $output "$name.out"
    $stderr = Join-Path $output "$name.err"
    $options = @('--headless', '--disable-gpu', '--no-first-run', "--window-size=$size",
        ('--user-data-dir="' + $profile + '"'), $action, ('"' + $uri + '"'))
    if ($uri.StartsWith('http://127.0.0.1:')) { $options += '--virtual-time-budget=2600' }
    $process = Start-Process -FilePath $BrowserPath -ArgumentList $options -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    # Keep the process handle open so Windows PowerShell can read ExitCode after exit.
    $null = $process.Handle
    if (!$process.WaitForExit(30000)) {
        $process.Kill()
        throw "Browser check timed out: $name"
    }
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw "Browser check failed ($($process.ExitCode)): $stderr" }
    return $stdout
}

$result = Invoke-Chromium 'functional' $fixtureUri '--dump-dom' '1440,900'
if (!(Select-String -LiteralPath $result -Pattern 'data-browser-check="pass"')) {
    $failure = Select-String -LiteralPath $result -Pattern 'data-browser-check="([^"]*)"'
    if ($failure) { throw $failure.Matches[0].Groups[1].Value }
    throw "Browser check did not run: $result"
}
$fixtureResult = Invoke-Chromium 'live-fixture' $liveFixtureUri '--dump-dom' '1440,900'
if (!(Select-String -LiteralPath $fixtureResult -Pattern 'data-live-fixture="pass"')) {
    $failure = Select-String -LiteralPath $fixtureResult -Pattern 'data-live-fixture="([^"]*)"'
    if ($failure) { throw $failure.Matches[0].Groups[1].Value }
    throw "Live fixture check did not run: $fixtureResult"
}

$overview = Join-Path $output 'overview-dark.png'
$details = Join-Path $output 'details-light.png'
$singleTown = Join-Path $output 'one-town.png'
$search = Join-Path $output 'search.png'
$searchPin = Join-Path $output 'search-pin.png'
$alerts = Join-Path $output 'active-alerts.png'
$mine = Join-Path $output 'mine-collapse.png'
$updates = Join-Path $output 'updates.png'
$food = Join-Path $output 'smoked-fish.png'
$livestock = Join-Path $output 'livestock.png'
$families = Join-Path $output 'families.png'
$chart = Join-Path $output 'chart-daily.png'
$chartMonthly = Join-Path $output 'chart-monthly.png'
$wealth = Join-Path $output 'wealth-all-time.png'
$wealthShort = Join-Path $output 'wealth-three-years.png'
$multiyear = Join-Path $output 'resource-all-time.png'
foreach ($test in @(@('switch','1440,900'), @('locator','1280,800'), @('buildings-stock','1707,900'), @('buildings-pit','1440,900'), @('workshop', '1178,888'), @('workshop-light', '920,740'), @('workshop-five', '1178,800'),
    @('chains','1280,900'), @('production-mine','1178,888'), @('production-alert','920,740'), @('collapse-detail','920,740'), @('production-mill','920,740'), @('production-sawpit','1440,900'))) {
    $uri = "$liveFixtureUri#$($test[0])"
    $result = Invoke-Chromium ($test[0] + '-fixture') $uri '--dump-dom' $test[1]
    if (!(Select-String -LiteralPath $result -Pattern 'data-live-fixture="pass"')) {
        throw "Workshop check failed. See $result"
    }
    $image = Join-Path $output ($test[0] + '.png')
    Invoke-Chromium $test[0] $uri ('--screenshot="' + $image + '"') $test[1] | Out-Null
}
$settlementOrder = Join-Path $output 'settlement-order.png'
Invoke-Chromium 'overview' ([uri]::new($sourcePath).AbsoluteUri) ('--screenshot="' + $overview + '"') '1440,900' | Out-Null
Invoke-Chromium 'details' "$fixtureUri#review" ('--screenshot="' + $details + '"') '1280,1000' | Out-Null
Invoke-Chromium 'one-town' "$fixtureUri#one-town" ('--screenshot="' + $singleTown + '"') '1440,900' | Out-Null
Invoke-Chromium 'search' "$fixtureUri#search-review" ('--screenshot="' + $search + '"') '1280,800' | Out-Null
Invoke-Chromium 'search-pin' "$fixtureUri#search-pin-review" ('--screenshot="' + $searchPin + '"') '1280,800' | Out-Null
Invoke-Chromium 'alerts' "$fixtureUri#alerts-review" ('--screenshot="' + $alerts + '"') '1280,800' | Out-Null
Invoke-Chromium 'mine' "$liveFixtureUri#mine" ('--screenshot="' + $mine + '"') '1280,800' | Out-Null
Invoke-Chromium 'updates' "$liveFixtureUri#review" ('--screenshot="' + $updates + '"') '1280,800' | Out-Null
Invoke-Chromium 'food' "$liveFixtureUri#food" ('--screenshot="' + $food + '"') '1280,800' | Out-Null
Invoke-Chromium 'livestock' "$liveFixtureUri#livestock" ('--screenshot="' + $livestock + '"') '1280,950' | Out-Null
Invoke-Chromium 'families' "$liveFixtureUri#families" ('--screenshot="' + $families + '"') '1280,1250' | Out-Null
Invoke-Chromium 'chart' "$liveFixtureUri#chart" ('--screenshot="' + $chart + '"') '1440,900' | Out-Null
Invoke-Chromium 'chart-monthly' "$liveFixtureUri#chart-monthly" ('--screenshot="' + $chartMonthly + '"') '920,740' | Out-Null
foreach ($test in @(@('choices', (Join-Path $output 'choices.png'), '1707,900'), @('choice-map', (Join-Path $output 'choice-map.png'), '1280,800'), @('regions', (Join-Path $output 'regions.png'), '1280,800'), @('region-chart', (Join-Path $output 'region-chart.png'), '920,740'), @('buildings', (Join-Path $output 'buildings.png'), '1707,900'), @('buildings-light', (Join-Path $output 'buildings-light.png'), '1478,800'), @('buildings-five', (Join-Path $output 'buildings-five.png'), '1707,900'), @('approval', (Join-Path $output 'approval.png'), '920,740'), @('oxen', (Join-Path $output 'oxen.png'), '920,740'), @('wealth', $wealth, '1440,900'), @('wealth-short', $wealthShort, '760,740'), @('multiyear', $multiyear, '1440,900'), @('settlement-order', $settlementOrder, '1440,900'))) {
    $result = Invoke-Chromium ($test[0] + '-fixture') "$liveFixtureUri#$($test[0])" '--dump-dom' $test[2]
    if (!(Select-String -LiteralPath $result -Pattern 'data-live-fixture="pass"')) {
        $failure = Select-String -LiteralPath $result -Pattern 'data-live-fixture="([^"]*)"'
        if ($failure) { throw $failure.Matches[0].Groups[1].Value }
        throw "Browser fixture check did not run: $result"
    }
    Invoke-Chromium $test[0] "$liveFixtureUri#$($test[0])" ('--screenshot="' + $test[1] + '"') $test[2] | Out-Null
}
Get-Item -LiteralPath $overview, $details, $singleTown, $search, $searchPin, $alerts, $mine, $updates, $food, $livestock, $families, $chart, $chartMonthly, $wealth, $wealthShort, $multiyear, $settlementOrder | Out-Null
Write-Output 'Functional checks passed. Open the screenshots for visual review:'
Write-Output $overview, $details, $singleTown, $search, $searchPin, $alerts, $mine, $updates, $food, $livestock, $families, $chart, $chartMonthly, $wealth, $wealthShort, $multiyear, $settlementOrder
if ($Live) {
    $liveUrl = 'http://127.0.0.1:47641/'
    $liveResult = Invoke-Chromium 'live' $liveUrl '--dump-dom' '1440,900'
    if (!(Select-String -LiteralPath $liveResult -SimpleMatch 'data-state="Live"')) {
        throw "The dashboard did not render a fresh game snapshot. See $liveResult"
    }
    $liveImage = Join-Path $output 'live.png'
    Invoke-Chromium 'live-screen' $liveUrl ('--screenshot="' + $liveImage + '"') '1707,900' | Out-Null
    Get-Item -LiteralPath $liveImage | Out-Null
    Write-Output $liveImage
}

