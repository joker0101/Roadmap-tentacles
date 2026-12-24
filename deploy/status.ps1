$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Enter-ProjectRoot
Write-Title 'Tentacles - состояние сервера'

$envMap = Read-EnvMap $script:EnvFilePath
if ($envMap.Count -eq 0) {
    Write-WarnLine 'Сервер ещё не настроен. Запустите start.bat.'
    exit 0
}

$browserUrl = Get-BrowserUrl $envMap
$port = [string]$envMap['TENTACLES_PORT']
if (-not $port) { $port = '8080' }
$bind = [string]$envMap['HOST_BIND']
$healthHost = $bind
if (-not $healthHost -or $healthHost -eq '0.0.0.0' -or $healthHost -eq 'localhost') {
    $healthHost = '127.0.0.1'
}

Write-Host ('Адрес приложения:      ' + $browserUrl) -ForegroundColor Cyan
if ($envMap.Contains('WORKSPACE_SETUP_CODE') -and $envMap['WORKSPACE_SETUP_CODE']) {
    Write-Host ('Код доступа владельца: ' + $envMap['WORKSPACE_SETUP_CODE']) -ForegroundColor Yellow
}
Write-Host ('Папка вложений:        ' + (Join-Path $script:ProjectRoot 'data\attachments')) -ForegroundColor DarkGray
Write-Host ''

if (-not (Assert-DockerReady)) {
    exit 1
}

Write-Step 'Контейнеры:'
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& docker compose --env-file .env.docker ps -a
$ErrorActionPreference = $prevPref

Write-Host ''
$friends = ''
$envFile = Join-Path $script:ProjectRoot '.env.docker'
if (Test-Path -LiteralPath $envFile) { $friends = ((Get-Content -LiteralPath $envFile -Encoding UTF8 | Where-Object { $_ -match '^BOARD_PUBLIC_URL=' }) -replace '^BOARD_PUBLIC_URL=', '').Trim() }
if ($friends) { Write-Host ('Адрес для друзей:      ' + $friends) -ForegroundColor Green }
if (Test-HealthEndpoint ('http://' + $healthHost + ':' + $port + '/api/health')) {
    Write-Ok 'Сайт отвечает и база данных подключена!'
} else {
    Write-WarnLine 'Сайт сейчас не отвечает. Попробуйте запустить start.bat.'
}
