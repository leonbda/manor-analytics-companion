$ErrorActionPreference = 'Stop'
$port = 47641
if ($env:MANOR_ANALYTICS_PORT) {
    if ($env:MANOR_ANALYTICS_PORT -notmatch '^[1-9][0-9]{0,4}$' -or [int]$env:MANOR_ANALYTICS_PORT -gt 65535) {
        throw 'MANOR_ANALYTICS_PORT must be a port number from 1 to 65535.'
    }
    $port = [int]$env:MANOR_ANALYTICS_PORT
}
$url = "http://127.0.0.1:$port/"

function Test-Dashboard {
    try {
        $page = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
        return $page.Content.Contains('<title>ManorAnalytics')
    } catch {
        return $false
    }
}

if (!(Test-Dashboard)) {
    $runtime = (Get-Command node.exe -ErrorAction Stop).Source
    $server = Join-Path $PSScriptRoot 'server.mjs'
    $env:MANOR_ANALYTICS_PORT = "$port"
    $service = Start-Process -FilePath $runtime -ArgumentList ('"' + $server + '"') -WindowStyle Hidden -PassThru
    for ($attempt = 0; $attempt -lt 25; $attempt++) {
        Start-Sleep -Milliseconds 200
        if (Test-Dashboard) { break }
        if ($service.HasExited) { throw "The local dashboard could not start on port $port." }
    }
    if (!(Test-Dashboard)) { throw "The local dashboard did not respond on port $port." }
}
if ($env:MANOR_ANALYTICS_NO_BROWSER -ne '1') { Start-Process $url }
