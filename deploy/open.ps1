$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Enter-ProjectRoot

$envMap = Read-EnvMap $script:EnvFilePath
if ($envMap.Count -eq 0) {
    & (Join-Path $PSScriptRoot 'start.ps1')
    exit $LASTEXITCODE
}
$port = [string]$envMap['TENTACLES_PORT']
if (-not $port) { $port = '8080' }
$url = Get-BrowserUrl $envMap
if (Test-HealthEndpoint ('http://127.0.0.1:' + $port + '/api/health')) {
    Start-Process $url | Out-Null
    exit 0
}
Write-Host 'Сервер ТЕНТАКЛИ сейчас не запущен - запускаю...' -ForegroundColor Yellow
& (Join-Path $PSScriptRoot 'start.ps1')
exit $LASTEXITCODE
