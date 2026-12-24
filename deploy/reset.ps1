$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Enter-ProjectRoot
Write-Title 'Tentacles - сброс базы данных'

$envMap = Read-EnvMap $script:EnvFilePath
if (-not (Assert-DockerReady)) {
    exit 1
}

$vol = Get-DatabaseVolumeName
if (-not (Test-DatabaseVolumeExists)) {
    Write-Ok 'Тома базы данных пока нет - ничего сбрасывать.'
    exit 0
}

Write-WarnLine ('Это действие УДАЛИТ том базы данных "' + $vol + '".')
Write-Host '  - Карты, пользователи и история версий в БУДУТ УДАЛЕНЫ.' -ForegroundColor Yellow
Write-Host '  - Файлы в папке data\attachments НЕ удаляются.' -ForegroundColor Green
Write-Host '  - Файл .env.docker (пароли и код доступа) остаётся как есть.' -ForegroundColor Green
Write-Host ''

$confirm = Confirm-YesNo 'Продолжить сброс базы данных?' -defaultNo
if (-not $confirm) {
    Write-Host 'Сброс отменён.' -ForegroundColor DarkGray
    exit 0
}

if (-not (Remove-DatabaseVolume)) {
    exit 1
}

Write-Ok 'База сброшена. При следующем запуске start.bat она создастся заново.'
