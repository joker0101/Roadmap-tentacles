$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Enter-ProjectRoot
Write-Title 'Tentacles - остановка сервера'

if (-not (Test-Path -LiteralPath $script:EnvFilePath)) {
    Write-WarnLine 'Файл .env.docker не найден — похоже, сервер ещё не запускался.'
    exit 0
}

if (-not (Assert-DockerReady)) {
    exit 1
}

Write-Step 'Останавливаю контейнеры (карты, история и вложения сохраняются)...'
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$global:LASTEXITCODE = 0
& docker compose --env-file .env.docker down
$exitCode = $LASTEXITCODE
$ErrorActionPreference = $prevPref

if ($exitCode -ne 0) {
    Write-ErrLine 'Не удалось корректно остановить контейнеры.'
    exit 1
}

Write-Ok 'Сервер остановлен. Ваши карты и файлы в безопасности (data\attachments и база данных сохранены).'
Write-Host 'Чтобы запустить снова, откройте start.bat.' -ForegroundColor DarkGray
